/**
 * Sincronización entre dispositivos.
 *
 * Modelo: cada registro viaja entero con la fecha de su última modificación.
 * Al sincronizar se bajan los cambios del servidor posteriores al último
 * cursor, se fusionan («gana la modificación más reciente», registro a
 * registro) y se suben los registros locales pendientes. Los borrados viajan
 * como lápidas, así que también se propagan.
 *
 * La app funciona siempre sin conexión: los cambios quedan marcados como
 * pendientes y se suben cuando vuelve la red.
 */
import { create } from 'zustand';
import { getDirtyRows, markAllDirty, markClean, metaDel, metaGet, metaSet } from '@/db/db';
import { applyIncoming, flushWrites, onLocalChange, type IncomingRow } from '@/state/store';
import { COLLECTIONS, type Collection } from '@/types';
import {
  SupabaseClient,
  SyncError,
  normalizeUrl,
  validateConfig,
  type PushRow,
  type Remote,
  type RemoteRow,
  type SupabaseConfig,
  type SupabaseSession,
} from './supabase';

interface SyncMeta {
  cursor: string | null;
  lastSyncAt: number | null;
  userId: string | null;
  /**
   * Primera sincronización de este dispositivo con la cuenta: si la cuenta ya
   * tiene ajustes guardados, se adoptan (un dispositivo recién configurado no
   * debe pisar la disponibilidad, los avisos, etc. que ya tenías).
   */
  adoptSettings?: boolean;
}

export type SyncStatus = 'off' | 'idle' | 'syncing' | 'offline' | 'error';

interface SyncState {
  config: SupabaseConfig | null;
  email: string | null;
  status: SyncStatus;
  error: string | null;
  lastSyncAt: number | null;
  /** Registros locales pendientes de subir. */
  pending: number;
}

export const useSync = create<SyncState>(() => ({
  config: null,
  email: null,
  status: 'off',
  error: null,
  lastSyncAt: null,
  pending: 0,
}));

const KEY_CONFIG = 'sync.config';
const KEY_SESSION = 'sync.session';
const KEY_META = 'sync.meta';
/** Margen al usar el cursor, por si el servidor confirma transacciones fuera de orden. */
const CURSOR_OVERLAP_MS = 5000;

let client: SupabaseClient | null = null;
let meta: SyncMeta = { cursor: null, lastSyncAt: null, userId: null };
let running: Promise<void> | null = null;
let again = false;
let debounce: ReturnType<typeof setTimeout> | null = null;
let started = false;

function envConfig(): SupabaseConfig | null {
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
  return url && anonKey ? { url, anonKey } : null;
}

function makeClient(config: SupabaseConfig, session: SupabaseSession | null): SupabaseClient {
  return new SupabaseClient(config, session, (next) => {
    if (next) void metaSet(KEY_SESSION, next);
    else {
      void metaDel(KEY_SESSION);
      useSync.setState({ email: null, status: 'off' });
    }
  });
}

/* ───────────── Núcleo (independiente del servidor, se prueba con uno falso) ───────────── */

export function remoteToIncoming(rows: RemoteRow[]): IncomingRow[] {
  const out: IncomingRow[] = [];
  for (const r of rows) {
    if (!COLLECTIONS.includes(r.collection as Collection)) continue;
    out.push({
      collection: r.collection as Collection,
      id: r.id,
      data: r.data,
      deleted: !!r.deleted,
      updatedAt: Number(r.client_updated_at) || 0,
    });
  }
  return out;
}

export interface SyncResult {
  pulled: number;
  applied: number;
  pushed: number;
  cursor: string | null;
}

/** Una pasada completa de sincronización contra `remote`. */
export async function syncOnce(
  remote: Remote,
  cursor: string | null,
  opts: { adoptSettings?: boolean } = {},
): Promise<SyncResult> {
  await flushWrites();
  const since = cursor ? new Date(new Date(cursor).getTime() - CURSOR_OVERLAP_MS).toISOString() : null;
  const pulled = await remote.pull(since);
  const incoming = remoteToIncoming(pulled);
  let applied = 0;
  if (opts.adoptSettings) {
    const settings = incoming.find((r) => r.collection === 'settings' && r.id === 'main' && !r.deleted);
    if (settings) applied += applyIncoming([settings], { force: true });
  }
  applied += applyIncoming(incoming);
  await flushWrites();

  const dirty = await getDirtyRows();
  if (dirty.length > 0) {
    const rows: PushRow[] = dirty.map((r) => ({
      collection: r.collection,
      id: r.id,
      data: r.deleted === 1 ? null : r.data,
      deleted: r.deleted === 1,
      client_updated_at: r.updatedAt,
    }));
    await remote.push(rows);
    await markClean(dirty);
  }

  let next = cursor;
  // Se comparan como fechas: el servidor no siempre devuelve el mismo nº de decimales.
  for (const r of pulled) if (!next || Date.parse(r.updated_at) > Date.parse(next)) next = r.updated_at;
  return { pulled: pulled.length, applied, pushed: dirty.length, cursor: next };
}

/* ───────────── Estado y disparadores ───────────── */

async function refreshPending(): Promise<void> {
  try {
    useSync.setState({ pending: (await getDirtyRows()).length });
  } catch {
    /* sin acceso al almacenamiento */
  }
}

export async function initSync(): Promise<void> {
  const [savedConfig, session, savedMeta] = await Promise.all([
    metaGet<SupabaseConfig>(KEY_CONFIG),
    metaGet<SupabaseSession>(KEY_SESSION),
    metaGet<SyncMeta>(KEY_META),
  ]);
  const config = savedConfig ?? envConfig();
  if (savedMeta) meta = savedMeta;
  if (config) {
    client = makeClient(config, session ?? null);
    useSync.setState({
      config,
      email: session?.email ?? null,
      status: session ? 'idle' : 'off',
      lastSyncAt: meta.lastSyncAt,
    });
  }
  if (!started) {
    started = true;
    onLocalChange(() => {
      void refreshPending();
      scheduleSync(4000);
    });
    window.addEventListener('online', () => scheduleSync(500));
    window.addEventListener('offline', () => {
      if (useSync.getState().status !== 'off') useSync.setState({ status: 'offline' });
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') scheduleSync(800);
    });
    setInterval(() => {
      if (document.visibilityState === 'visible') scheduleSync(0);
    }, 90_000);
  }
  if (session) scheduleSync(1500);
}

export function scheduleSync(delay = 0): void {
  if (!client?.currentSession) return;
  if (debounce) clearTimeout(debounce);
  debounce = setTimeout(() => void syncNow(), delay);
}

/** Sincroniza ahora. Nunca lanza: el resultado queda en `useSync`. */
export async function syncNow(): Promise<void> {
  if (!client?.currentSession) return;
  if (running) {
    again = true;
    return running;
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    useSync.setState({ status: 'offline' });
    return;
  }
  const active = client;
  useSync.setState({ status: 'syncing', error: null });
  running = (async () => {
    try {
      const result = await syncOnce(active, meta.cursor, { adoptSettings: !!meta.adoptSettings });
      meta = { ...meta, cursor: result.cursor, lastSyncAt: Date.now(), adoptSettings: false };
      await metaSet(KEY_META, meta);
      useSync.setState({ status: 'idle', error: null, lastSyncAt: meta.lastSyncAt });
    } catch (err) {
      const e = err instanceof SyncError ? err : new SyncError(err instanceof Error ? err.message : 'Error desconocido', 'server');
      if (e.code === 'network') useSync.setState({ status: 'offline', error: null });
      else if (e.code === 'auth' && !active.currentSession) useSync.setState({ status: 'off', error: e.message, email: null });
      else useSync.setState({ status: 'error', error: e.message });
    } finally {
      running = null;
      await refreshPending();
      if (again) {
        again = false;
        scheduleSync(1000);
      }
    }
  })();
  return running;
}

/** Guarda la conexión con el proyecto de Supabase. Devuelve un mensaje de error o null. */
export async function saveSyncConfig(input: SupabaseConfig): Promise<string | null> {
  const config = { url: normalizeUrl(input.url), anonKey: input.anonKey.trim() };
  const problem = validateConfig(config);
  if (problem) return problem;
  const previous = useSync.getState().config;
  const changed = !previous || previous.url !== config.url || previous.anonKey !== config.anonKey;
  await metaSet(KEY_CONFIG, config);
  if (changed) {
    await metaDel(KEY_SESSION);
    meta = { cursor: null, lastSyncAt: null, userId: null };
    await metaSet(KEY_META, meta);
    client = makeClient(config, null);
    useSync.setState({ config, email: null, status: 'off', error: null, lastSyncAt: null });
  }
  return null;
}

export async function removeSyncConfig(): Promise<void> {
  await client?.signOut();
  client = null;
  meta = { cursor: null, lastSyncAt: null, userId: null };
  await Promise.all([metaDel(KEY_CONFIG), metaDel(KEY_SESSION), metaDel(KEY_META)]);
  useSync.setState({ config: envConfig(), email: null, status: 'off', error: null, lastSyncAt: null });
  const env = envConfig();
  if (env) client = makeClient(env, null);
}

async function afterLogin(session: SupabaseSession): Promise<void> {
  // Cuenta nueva (o distinta) en este dispositivo: se sube todo y se baja todo.
  if (meta.userId !== session.userId) {
    await flushWrites();
    await markAllDirty();
    meta = { cursor: null, lastSyncAt: null, userId: session.userId, adoptSettings: true };
    await metaSet(KEY_META, meta);
  }
  useSync.setState({ email: session.email, status: 'idle', error: null });
  await syncNow();
}

/** Inicia sesión. Devuelve un mensaje de error o null si todo fue bien. */
export async function signIn(email: string, password: string): Promise<string | null> {
  if (!client) return 'Primero indica la URL y la clave de tu proyecto.';
  try {
    await afterLogin(await client.signIn(email.trim(), password));
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : 'No se ha podido iniciar sesión.';
  }
}

/**
 * Crea la cuenta. Devuelve `{ error }`, o `{ confirm: true }` si Supabase pide
 * confirmar el correo antes de poder entrar.
 */
export async function signUp(email: string, password: string): Promise<{ error?: string; confirm?: boolean }> {
  if (!client) return { error: 'Primero indica la URL y la clave de tu proyecto.' };
  try {
    const session = await client.signUp(email.trim(), password);
    if (!session) return { confirm: true };
    await afterLogin(session);
    return {};
  } catch (err) {
    return { error: err instanceof Error ? err.message : 'No se ha podido crear la cuenta.' };
  }
}

export async function signOut(): Promise<void> {
  await client?.signOut();
  useSync.setState({ email: null, status: 'off', error: null });
}
