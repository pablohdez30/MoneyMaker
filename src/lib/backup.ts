/**
 * Copias de seguridad: exportar todo a un archivo JSON, restaurarlo (sustituyendo
 * o combinando) y borrar todos los datos. Antes de cualquier operación
 * destructiva se guarda una copia automática en el dispositivo.
 */
import { fileAll, filePut, filesClear, snapshotCreate, snapshotGet, type Row } from '@/db/db';
import { APP_VERSION, defaultSettings, newCourse, normalizeRecord } from '@/state/defaults';
import { applyIncoming, commit, flushWrites, getData, type IncomingRow, type Op } from '@/state/store';
import { COLLECTIONS, type AppData, type Collection } from '@/types';

export interface BackupFile {
  app: 'aula';
  format: 1;
  appVersion: string;
  exportedAt: string;
  data: Record<Collection, unknown[]>;
  files?: { id: string; name: string; mime: string; base64: string }[];
}

type ArrayCollection = Exclude<Collection, 'settings'>;
const ARRAY_COLLECTIONS = COLLECTIONS.filter((c): c is ArrayCollection => c !== 'settings');

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error ?? new Error('No se pudo leer el archivo'));
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.readAsDataURL(blob);
  });
}

function base64ToBlob(base64: string, mime: string): Blob {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

export function dataToBackup(data: AppData): BackupFile {
  return {
    app: 'aula',
    format: 1,
    appVersion: APP_VERSION,
    exportedAt: new Date().toISOString(),
    data: {
      courses: data.courses,
      subjects: data.subjects,
      tasks: data.tasks,
      events: data.events,
      exams: data.exams,
      sessions: data.sessions,
      logs: data.logs,
      grades: data.grades,
      settings: [data.settings],
    },
  };
}

/** Genera la copia completa (opcionalmente con los archivos adjuntos). */
export async function buildBackup(includeFiles = true): Promise<BackupFile> {
  await flushWrites();
  const backup = dataToBackup(getData());
  if (includeFiles) {
    try {
      const files = await fileAll();
      backup.files = await Promise.all(
        files.map(async (f) => ({ id: f.id, name: f.name, mime: f.mime, base64: await blobToBase64(f.blob) })),
      );
    } catch {
      backup.files = [];
    }
  }
  return backup;
}

export interface BackupSummary {
  exportedAt: string;
  counts: Record<Collection, number>;
  total: number;
  files: number;
}

export type ParseResult = { ok: true; backup: BackupFile; summary: BackupSummary } | { ok: false; error: string };

/** Valida el contenido de un archivo de copia antes de tocar ningún dato. */
export function parseBackup(text: string): ParseResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: 'El archivo no es un JSON válido. ¿Seguro que es una copia de seguridad de Aula?' };
  }
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'El archivo está vacío o dañado.' };
  const b = raw as Partial<BackupFile>;
  if (b.app !== 'aula' || !b.data || typeof b.data !== 'object') {
    return { ok: false, error: 'Este archivo no es una copia de seguridad de Aula.' };
  }
  if (typeof b.format !== 'number' || b.format > 1) {
    return { ok: false, error: 'La copia se creó con una versión más nueva de la app. Actualiza Aula y vuelve a intentarlo.' };
  }
  const data = {} as Record<Collection, unknown[]>;
  const counts = {} as Record<Collection, number>;
  let total = 0;
  for (const c of COLLECTIONS) {
    const list = (b.data as Record<string, unknown>)[c];
    const valid = Array.isArray(list) ? list.filter((r) => normalizeRecord(c, r) !== null) : [];
    data[c] = valid;
    counts[c] = valid.length;
    if (c !== 'settings') total += valid.length;
  }
  if (total === 0 && counts.settings === 0) return { ok: false, error: 'La copia no contiene datos.' };
  const files = Array.isArray(b.files) ? b.files.filter((f) => f && typeof f.id === 'string' && typeof f.base64 === 'string') : [];
  return {
    ok: true,
    backup: { app: 'aula', format: 1, appVersion: b.appVersion ?? '', exportedAt: b.exportedAt ?? '', data, files },
    summary: { exportedAt: b.exportedAt ?? '', counts, total, files: files.length },
  };
}

function backupRows(backup: BackupFile, stamp: number | null): IncomingRow[] {
  const rows: IncomingRow[] = [];
  for (const c of COLLECTIONS) {
    for (const raw of backup.data[c] ?? []) {
      const rec = normalizeRecord(c, raw);
      if (!rec) continue;
      rows.push({ collection: c, id: rec.id, data: rec, deleted: false, updatedAt: stamp ?? rec.updatedAt ?? 0 });
    }
  }
  return rows;
}

/**
 * Restaura una copia.
 *  - `replace`: los datos quedan exactamente como en la copia.
 *  - `merge`: se combinan con los actuales; en caso de conflicto gana el
 *    registro modificado más recientemente.
 * Lo restaurado se marca para sincronizar, así llega también al resto de dispositivos.
 */
export async function restoreBackup(backup: BackupFile, mode: 'replace' | 'merge'): Promise<number> {
  await flushWrites();
  await snapshotCreate(mode === 'replace' ? 'Antes de restaurar una copia' : 'Antes de combinar una copia');
  let applied: number;
  if (mode === 'replace') {
    const keep = new Map<Collection, Set<string>>();
    for (const c of COLLECTIONS) {
      keep.set(c, new Set((backup.data[c] ?? []).map((r) => (r as { id: string }).id)));
    }
    const state = getData();
    const dels: Op[] = [];
    for (const c of ARRAY_COLLECTIONS) {
      for (const rec of state[c]) if (!keep.get(c)!.has(rec.id)) dels.push({ c, del: rec.id });
    }
    commit(dels);
    applied = applyIncoming(backupRows(backup, Date.now()), { force: true, dirty: true });
  } else {
    applied = applyIncoming(backupRows(backup, null), { dirty: true });
  }
  for (const f of backup.files ?? []) {
    try {
      await filePut({ id: f.id, name: f.name, mime: f.mime, blob: base64ToBlob(f.base64, f.mime) });
    } catch {
      /* un adjunto dañado no impide restaurar el resto */
    }
  }
  ensureCourse();
  await flushWrites();
  return applied;
}

/** Garantiza que siempre hay un curso activo válido. */
function ensureCourse(): void {
  const state = getData();
  const ops: Op[] = [];
  let courses = state.courses;
  if (courses.length === 0) {
    const course = newCourse();
    ops.push({ c: 'courses', put: course });
    courses = [course];
  }
  if (!courses.some((c) => c.id === state.settings.activeCourseId)) {
    const latest = [...courses].sort((a, b) => b.startDate.localeCompare(a.startDate))[0];
    ops.push({ c: 'settings', put: { ...state.settings, activeCourseId: latest.id } });
  }
  commit(ops);
}

/** Recupera una copia automática guardada en el dispositivo. */
export async function restoreSnapshot(id: string): Promise<boolean> {
  const snap = await snapshotGet(id);
  if (!snap) return false;
  const data = {} as Record<Collection, unknown[]>;
  for (const c of COLLECTIONS) data[c] = [];
  for (const row of snap.rows as Row[]) {
    if (row.deleted === 1 || !COLLECTIONS.includes(row.collection)) continue;
    data[row.collection].push(row.data);
  }
  await restoreBackup({ app: 'aula', format: 1, appVersion: APP_VERSION, exportedAt: new Date(snap.createdAt).toISOString(), data }, 'replace');
  return true;
}

/**
 * Borra todos los datos (dejando una copia automática). Con la sincronización
 * activa el borrado se propaga también al resto de dispositivos.
 */
export async function wipeAllData(): Promise<void> {
  await flushWrites();
  await snapshotCreate('Antes de borrar todos los datos');
  const state = getData();
  const ops: Op[] = [];
  for (const c of ARRAY_COLLECTIONS) for (const rec of state[c]) ops.push({ c, del: rec.id });
  const course = newCourse();
  const fresh = defaultSettings();
  ops.push({ c: 'courses', put: course });
  ops.push({
    c: 'settings',
    put: { ...fresh, theme: state.settings.theme, accent: state.settings.accent, activeCourseId: course.id, onboarded: true },
  });
  commit(ops);
  try {
    await filesClear();
  } catch {
    /* los adjuntos huérfanos no afectan al resto */
  }
  await flushWrites();
}
