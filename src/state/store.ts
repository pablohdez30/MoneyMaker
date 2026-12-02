/**
 * Estado global de datos (Zustand) con guardado automático en IndexedDB.
 *
 * Toda modificación pasa por `commit()`: actualiza la memoria al instante y
 * encola la escritura en disco. No hay botón «Guardar»: nada se pierde al
 * cerrar la app.
 */
import { create } from 'zustand';
import { getAllRows, putRows, requestPersistence, type Row } from '@/db/db';
import { COLLECTIONS, type AppData, type Collection, type CollectionMap, type ID } from '@/types';
import { defaultSettings, newCourse, normalizeRecord } from './defaults';
import { applyTheme } from './theme';

export interface DataState extends AppData {
  ready: boolean;
  loadError: string | null;
  /** Último error al escribir en disco (null si todo va bien). */
  saveError: string | null;
}

export const DEFAULT_COURSE_ID = 'course-default';

function emptyData(): AppData {
  return {
    courses: [],
    subjects: [],
    tasks: [],
    events: [],
    exams: [],
    sessions: [],
    logs: [],
    grades: [],
    settings: defaultSettings(),
  };
}

export const useData = create<DataState>(() => ({
  ...emptyData(),
  ready: false,
  loadError: null,
  saveError: null,
}));

/** Acceso al estado actual fuera de React. */
export const getData = (): DataState => useData.getState();

/* ───────────────────────────── Operaciones ───────────────────────────── */

export type PutOp = { [C in Collection]: { c: C; put: CollectionMap[C] } }[Collection];
export type DelOp = { c: Exclude<Collection, 'settings'>; del: ID };
export type Op = PutOp | DelOp;

type ArrayCollection = Exclude<Collection, 'settings'>;

/** Fecha de borrado de los registros eliminados (para resolver conflictos al sincronizar). */
const tombstones = new Map<string, number>();
const rowKey = (collection: string, id: string) => `${collection}\u0000${id}`;

function rowsToData(rows: Row[]): { data: AppData; hasSettings: boolean } {
  const data = emptyData();
  let hasSettings = false;
  tombstones.clear();
  for (const row of rows) {
    if (!COLLECTIONS.includes(row.collection)) continue;
    if (row.deleted === 1) {
      tombstones.set(rowKey(row.collection, row.id), row.updatedAt);
      continue;
    }
    const rec = normalizeRecord(row.collection, row.data);
    if (!rec) continue;
    if (row.collection === 'settings') {
      if (row.id === 'main') {
        data.settings = rec as AppData['settings'];
        hasSettings = true;
      }
    } else {
      (data[row.collection] as unknown[]).push(rec);
    }
  }
  return { data, hasSettings };
}

/* ───────────── cola de escritura ───────────── */

let pending: Row[] = [];
let writeChain: Promise<void> = Promise.resolve();
let flushScheduled = false;
const changeListeners = new Set<() => void>();

const tabId = Math.random().toString(36).slice(2);
let channel: BroadcastChannel | null = null;
try {
  if (typeof BroadcastChannel !== 'undefined') channel = new BroadcastChannel('aula-data');
} catch {
  channel = null;
}

function scheduleFlush(): void {
  if (flushScheduled) return;
  flushScheduled = true;
  queueMicrotask(() => {
    flushScheduled = false;
    const batch = pending;
    pending = [];
    if (batch.length === 0) return;
    writeChain = writeChain
      .then(() => putRows(batch))
      .then(() => {
        if (useData.getState().saveError) useData.setState({ saveError: null });
        channel?.postMessage({ type: 'changed', from: tabId });
        for (const l of changeListeners) l();
      })
      .catch((err: unknown) => {
        console.error('[store] Error al guardar', err);
        // Reintentamos en la siguiente escritura para no perder los cambios.
        pending = [...batch, ...pending];
        useData.setState({
          saveError: 'No se han podido guardar los últimos cambios en el dispositivo. Comprueba el espacio libre.',
        });
      });
  });
}

/** Espera a que todo lo pendiente esté escrito en disco. */
export function flushWrites(): Promise<void> {
  return new Promise((resolve) => {
    queueMicrotask(() => {
      void writeChain.then(() => resolve());
    });
  });
}

/** Se avisa tras cada escritura local (lo usa la sincronización). */
export function onLocalChange(listener: () => void): () => void {
  changeListeners.add(listener);
  return () => changeListeners.delete(listener);
}

/**
 * Aplica un lote de cambios de forma atómica en memoria y lo encola para disco.
 * Devuelve la marca de tiempo aplicada a los registros.
 */
export function commit(ops: Op[], opts: { at?: number } = {}): number {
  if (ops.length === 0) return Date.now();
  const now = opts.at ?? Date.now();
  const state = useData.getState();
  const next: Partial<DataState> = {};
  const maps = new Map<ArrayCollection, Map<ID, unknown>>();
  const rows: Row[] = [];

  const mapFor = (c: ArrayCollection) => {
    let m = maps.get(c);
    if (!m) {
      m = new Map((state[c] as { id: ID }[]).map((r) => [r.id, r]));
      maps.set(c, m);
    }
    return m;
  };

  for (const op of ops) {
    if ('put' in op) {
      const record = { ...op.put, updatedAt: now };
      if (op.c === 'settings') {
        next.settings = record as AppData['settings'];
      } else {
        mapFor(op.c).set(record.id, record);
      }
      tombstones.delete(rowKey(op.c, record.id));
      rows.push({ collection: op.c, id: record.id, data: record, updatedAt: now, deleted: 0, dirty: 1 });
    } else {
      const m = mapFor(op.c);
      if (!m.has(op.del)) continue;
      m.delete(op.del);
      tombstones.set(rowKey(op.c, op.del), now);
      rows.push({ collection: op.c, id: op.del, data: null, updatedAt: now, deleted: 1, dirty: 1 });
    }
  }
  for (const [c, m] of maps) (next as Record<string, unknown>)[c] = Array.from(m.values());
  useData.setState(next);
  if (next.settings) applyTheme(next.settings);
  pending.push(...rows);
  scheduleFlush();
  return now;
}

/* ───────────── carga ───────────── */

let reloadTimer: ReturnType<typeof setTimeout> | null = null;

/** Vuelve a leer todo de IndexedDB (tras sincronizar, importar o cambios en otra pestaña). */
export async function reloadFromDB(): Promise<void> {
  const rows = await getAllRows();
  const { data } = rowsToData(rows);
  useData.setState({ ...data, ready: true, loadError: null });
  applyTheme(data.settings);
}

export async function initStore(): Promise<void> {
  try {
    const rows = await getAllRows();
    const { data, hasSettings } = rowsToData(rows);
    useData.setState({ ...data, ready: true, loadError: null });
    applyTheme(data.settings);

    // Primera ejecución: creamos los ajustes y un curso académico por defecto.
    // El id fijo evita duplicados cuando dos dispositivos nuevos se sincronizan.
    const ops: Op[] = [];
    let settings = data.settings;
    if (data.courses.length === 0) {
      const course = newCourse({ id: DEFAULT_COURSE_ID });
      ops.push({ c: 'courses', put: course });
      settings = { ...settings, activeCourseId: course.id };
      ops.push({ c: 'settings', put: settings });
    } else if (!hasSettings || !data.courses.some((c) => c.id === settings.activeCourseId)) {
      const latest = [...data.courses].sort((a, b) => b.startDate.localeCompare(a.startDate))[0];
      ops.push({ c: 'settings', put: { ...settings, activeCourseId: latest.id } });
    }
    // Marca de tiempo mínima: unos valores por defecto recién creados nunca deben
    // imponerse a los datos reales de otro dispositivo al sincronizar.
    if (ops.length) commit(ops, { at: hasSettings ? Date.now() : 1 });

    channel?.addEventListener('message', (ev: MessageEvent) => {
      const msg = ev.data as { type?: string; from?: string } | null;
      if (!msg || msg.from === tabId || msg.type !== 'changed') return;
      if (reloadTimer) clearTimeout(reloadTimer);
      reloadTimer = setTimeout(() => void reloadFromDB(), 200);
    });
    void requestPersistence();
  } catch (err) {
    console.error('[store] No se pudo abrir la base de datos', err);
    useData.setState({
      ready: true,
      loadError:
        'No se ha podido abrir el almacenamiento del dispositivo. Si estás en modo de navegación privada, sal de él y vuelve a abrir la app.',
    });
  }
}

/** Fecha de la última modificación local de un registro (0 si no existe). */
function localUpdatedAt(state: DataState, collection: Collection, id: ID): number {
  let at = tombstones.get(rowKey(collection, id)) ?? 0;
  if (collection === 'settings') {
    if (id === 'main') at = Math.max(at, state.settings.updatedAt);
  } else {
    const rec = (state[collection] as { id: ID; updatedAt: number }[]).find((r) => r.id === id);
    if (rec) at = Math.max(at, rec.updatedAt);
  }
  return at;
}

export interface IncomingRow {
  collection: Collection;
  id: ID;
  data: unknown;
  deleted: boolean;
  updatedAt: number;
}

/**
 * Fusiona registros llegados de fuera (sincronización o copia de seguridad).
 * Gana la modificación más reciente; lo que se aplica NO se marca como
 * pendiente de subir. Devuelve cuántos registros se han aplicado.
 */
export function applyIncoming(incoming: IncomingRow[], opts: { dirty?: boolean; force?: boolean } = {}): number {
  const state = useData.getState();
  const next: Partial<DataState> = {};
  const maps = new Map<ArrayCollection, Map<ID, unknown>>();
  const rows: Row[] = [];
  const mapFor = (c: ArrayCollection) => {
    let m = maps.get(c);
    if (!m) {
      m = new Map((state[c] as { id: ID }[]).map((r) => [r.id, r]));
      maps.set(c, m);
    }
    return m;
  };
  const dirty = opts.dirty ? 1 : 0;
  for (const row of incoming) {
    if (!COLLECTIONS.includes(row.collection)) continue;
    const local = localUpdatedAt(state, row.collection, row.id);
    if (!opts.force && row.updatedAt <= local) continue;
    if (row.deleted) {
      if (row.collection === 'settings') continue;
      mapFor(row.collection).delete(row.id);
      tombstones.set(rowKey(row.collection, row.id), row.updatedAt);
      rows.push({ collection: row.collection, id: row.id, data: null, updatedAt: row.updatedAt, deleted: 1, dirty });
      continue;
    }
    const rec = normalizeRecord(row.collection, row.data);
    if (!rec) continue;
    const record = { ...rec, id: row.id, updatedAt: row.updatedAt };
    if (row.collection === 'settings') {
      if (row.id !== 'main') continue;
      next.settings = record as AppData['settings'];
    } else {
      mapFor(row.collection).set(row.id, record);
    }
    tombstones.delete(rowKey(row.collection, row.id));
    rows.push({ collection: row.collection, id: row.id, data: record, updatedAt: row.updatedAt, deleted: 0, dirty });
  }
  if (rows.length === 0) return 0;
  for (const [c, m] of maps) (next as Record<string, unknown>)[c] = Array.from(m.values());
  useData.setState(next);
  if (next.settings) applyTheme(next.settings);
  pending.push(...rows);
  scheduleFlush();
  return rows.length;
}

/** Avisa a las demás pestañas de que deben recargar los datos. */
export function broadcastChange(): void {
  channel?.postMessage({ type: 'changed', from: tabId });
}
