/**
 * Almacenamiento local persistente (IndexedDB).
 *
 * - `records`: todas las entidades, una fila por registro. Las filas borradas se
 *   conservan como "lápidas" (`deleted = 1`) para poder propagar el borrado al
 *   sincronizar con otros dispositivos.
 * - `meta`: pares clave/valor locales al dispositivo (sesión de sincronización,
 *   avisos ya entregados…). Nunca se sincronizan.
 * - `files`: contenido de los archivos adjuntos.
 * - `snapshots`: copias automáticas previas a operaciones destructivas.
 *
 * Al cambiar el esquema hay que subir DB_VERSION y añadir un paso en `upgrade`
 * SIN borrar almacenes existentes: así una actualización de la app nunca pierde datos.
 */
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { Collection } from '@/types';

export const DB_NAME = 'aula-db';
export const DB_VERSION = 1;

export interface Row {
  collection: Collection;
  id: string;
  /** null cuando el registro está borrado. */
  data: unknown;
  updatedAt: number;
  deleted: 0 | 1;
  /** 1 = pendiente de subir al servidor de sincronización. */
  dirty: 0 | 1;
}

export interface StoredFile {
  id: string;
  name: string;
  mime: string;
  blob: Blob;
}

export interface Snapshot {
  id: string;
  createdAt: number;
  reason: string;
  rows: Row[];
}

interface AulaDB extends DBSchema {
  records: {
    key: [string, string];
    value: Row;
    indexes: { by_collection: string; by_dirty: number };
  };
  meta: { key: string; value: unknown };
  files: { key: string; value: StoredFile };
  snapshots: { key: string; value: Snapshot };
}

let dbPromise: Promise<IDBPDatabase<AulaDB>> | null = null;

export function getDB(): Promise<IDBPDatabase<AulaDB>> {
  if (!dbPromise) {
    dbPromise = openDB<AulaDB>(DB_NAME, DB_VERSION, {
      upgrade(db, oldVersion) {
        if (oldVersion < 1) {
          const records = db.createObjectStore('records', { keyPath: ['collection', 'id'] });
          records.createIndex('by_collection', 'collection');
          records.createIndex('by_dirty', 'dirty');
          db.createObjectStore('meta');
          db.createObjectStore('files', { keyPath: 'id' });
          db.createObjectStore('snapshots', { keyPath: 'id' });
        }
      },
      blocked() {
        console.warn('[db] Actualización bloqueada por otra pestaña abierta.');
      },
      blocking() {
        // Otra pestaña necesita actualizar el esquema: cerramos para no bloquearla.
        void dbPromise?.then((db) => db.close());
        dbPromise = null;
      },
    });
  }
  return dbPromise;
}

/** Solo para pruebas: olvida la conexión abierta. */
export async function closeDB(): Promise<void> {
  if (dbPromise) {
    (await dbPromise).close();
    dbPromise = null;
  }
}

export async function getAllRows(): Promise<Row[]> {
  return (await getDB()).getAll('records');
}

export async function getRow(collection: Collection, id: string): Promise<Row | undefined> {
  return (await getDB()).get('records', [collection, id]);
}

export async function putRows(rows: Row[]): Promise<void> {
  if (rows.length === 0) return;
  const tx = (await getDB()).transaction('records', 'readwrite');
  for (const row of rows) void tx.store.put(row);
  await tx.done;
}

export async function getDirtyRows(): Promise<Row[]> {
  return (await getDB()).getAllFromIndex('records', 'by_dirty', 1);
}

/** Marca como subidas las filas que no han cambiado desde que se leyeron. */
export async function markClean(pushed: Pick<Row, 'collection' | 'id' | 'updatedAt'>[]): Promise<void> {
  if (pushed.length === 0) return;
  const tx = (await getDB()).transaction('records', 'readwrite');
  for (const p of pushed) {
    const current = await tx.store.get([p.collection, p.id]);
    if (current && current.updatedAt === p.updatedAt && current.dirty === 1) {
      void tx.store.put({ ...current, dirty: 0 });
    }
  }
  await tx.done;
}

/** Marca todo como pendiente de subir (al conectar un servidor nuevo). */
export async function markAllDirty(): Promise<void> {
  const tx = (await getDB()).transaction('records', 'readwrite');
  let cursor = await tx.store.openCursor();
  while (cursor) {
    if (cursor.value.dirty !== 1) await cursor.update({ ...cursor.value, dirty: 1 });
    cursor = await cursor.continue();
  }
  await tx.done;
}

export async function clearRecords(): Promise<void> {
  await (await getDB()).clear('records');
}

/* ───────────── meta ───────────── */

export async function metaGet<T>(key: string): Promise<T | undefined> {
  return (await (await getDB()).get('meta', key)) as T | undefined;
}

export async function metaSet(key: string, value: unknown): Promise<void> {
  await (await getDB()).put('meta', value, key);
}

export async function metaDel(key: string): Promise<void> {
  await (await getDB()).delete('meta', key);
}

/* ───────────── archivos adjuntos ───────────── */

export async function filePut(file: StoredFile): Promise<void> {
  await (await getDB()).put('files', file);
}

export async function fileGet(id: string): Promise<StoredFile | undefined> {
  return (await getDB()).get('files', id);
}

export async function fileDel(id: string): Promise<void> {
  await (await getDB()).delete('files', id);
}

export async function fileAll(): Promise<StoredFile[]> {
  return (await getDB()).getAll('files');
}

export async function filesClear(): Promise<void> {
  await (await getDB()).clear('files');
}

/* ───────────── copias automáticas ───────────── */

const MAX_SNAPSHOTS = 5;

/** Guarda una copia de todos los registros antes de una operación destructiva. */
export async function snapshotCreate(reason: string): Promise<void> {
  const db = await getDB();
  const rows = await db.getAll('records');
  if (rows.every((r) => r.deleted === 1 || r.collection === 'settings')) return;
  const id = `${Date.now()}`;
  await db.put('snapshots', { id, createdAt: Date.now(), reason, rows });
  const keys = await db.getAllKeys('snapshots');
  const extra = keys.sort().slice(0, Math.max(0, keys.length - MAX_SNAPSHOTS));
  for (const k of extra) await db.delete('snapshots', k);
}

export async function snapshotList(): Promise<Omit<Snapshot, 'rows'>[]> {
  const all = await (await getDB()).getAll('snapshots');
  return all
    .map(({ id, createdAt, reason }) => ({ id, createdAt, reason }))
    .sort((a, b) => b.createdAt - a.createdAt);
}

export async function snapshotGet(id: string): Promise<Snapshot | undefined> {
  return (await getDB()).get('snapshots', id);
}

/** Pide al navegador que no borre los datos aunque falte espacio. */
export async function requestPersistence(): Promise<boolean> {
  try {
    if (navigator.storage?.persist) {
      if (await navigator.storage.persisted()) return true;
      return await navigator.storage.persist();
    }
  } catch {
    /* no disponible */
  }
  return false;
}

export async function storageEstimate(): Promise<{ usage: number; quota: number } | null> {
  try {
    if (navigator.storage?.estimate) {
      const e = await navigator.storage.estimate();
      return { usage: e.usage ?? 0, quota: e.quota ?? 0 };
    }
  } catch {
    /* no disponible */
  }
  return null;
}
