/**
 * Cliente mínimo de Supabase (autenticación + API REST) usando `fetch`.
 * No se usa la librería oficial para no añadir peso a la app: solo hacen falta
 * cuatro llamadas. La clave «anon/publishable» es pública por diseño; los datos
 * los protege la seguridad por filas (RLS) definida en `supabase/schema.sql`.
 */

export interface SupabaseConfig {
  url: string;
  anonKey: string;
}

export interface SupabaseSession {
  accessToken: string;
  refreshToken: string;
  /** Caducidad del token de acceso (ms). */
  expiresAt: number;
  userId: string;
  email: string;
}

export interface RemoteRow {
  collection: string;
  id: string;
  data: unknown;
  deleted: boolean;
  client_updated_at: number;
  /** Marca de tiempo del servidor (cursor de sincronización). */
  updated_at: string;
}

export type PushRow = Omit<RemoteRow, 'updated_at'>;

/** Lo que el motor de sincronización necesita de un servidor. */
export interface Remote {
  pull(since: string | null): Promise<RemoteRow[]>;
  push(rows: PushRow[]): Promise<void>;
}

export class SyncError extends Error {
  constructor(
    message: string,
    readonly code: 'network' | 'auth' | 'setup' | 'server' | 'config',
  ) {
    super(message);
    this.name = 'SyncError';
  }
}

export function normalizeUrl(url: string): string {
  let u = url.trim().replace(/\/+$/, '');
  if (u && !/^https?:\/\//i.test(u)) u = `https://${u}`;
  return u;
}

export function validateConfig(cfg: SupabaseConfig): string | null {
  const url = normalizeUrl(cfg.url);
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' && parsed.hostname !== 'localhost' && parsed.hostname !== '127.0.0.1') {
      return 'La URL del proyecto debe empezar por https://';
    }
  } catch {
    return 'La URL del proyecto no es válida. Debe ser como https://abcdefgh.supabase.co';
  }
  if (cfg.anonKey.trim().length < 20) return 'La clave pública (anon / publishable) parece incompleta.';
  return null;
}

interface AuthResponse {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  user?: { id?: string; email?: string };
  id?: string;
  email?: string;
}

function authMessage(raw: string, status: number): string {
  const m = raw.toLowerCase();
  if (m.includes('invalid login') || m.includes('invalid_credentials')) return 'Correo o contraseña incorrectos.';
  if (m.includes('email not confirmed')) return 'Confirma tu correo (te hemos enviado un enlace) y vuelve a iniciar sesión.';
  if (m.includes('already registered') || m.includes('user_already_exists')) return 'Ya existe una cuenta con ese correo. Inicia sesión.';
  if (m.includes('password') && (m.includes('least') || m.includes('weak'))) return 'La contraseña es demasiado corta (mínimo 6 caracteres).';
  if (m.includes('rate limit') || status === 429) return 'Demasiados intentos. Espera unos minutos y vuelve a probar.';
  if (m.includes('signups not allowed') || m.includes('signup_disabled')) return 'El registro de usuarios está desactivado en tu proyecto de Supabase.';
  if (m.includes('invalid api key') || m.includes('no api key')) return 'La clave pública no es válida para ese proyecto.';
  return raw || `Error ${status}`;
}

async function readError(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as Record<string, unknown>;
    const msg = body.msg ?? body.message ?? body.error_description ?? body.error ?? body.hint;
    return typeof msg === 'string' ? msg : JSON.stringify(body);
  } catch {
    return res.statusText;
  }
}

export class SupabaseClient implements Remote {
  private refreshing: Promise<SupabaseSession> | null = null;

  constructor(
    private readonly config: SupabaseConfig,
    private session: SupabaseSession | null,
    private readonly onSession: (session: SupabaseSession | null) => void,
    private readonly fetchImpl: typeof fetch = (...args) => fetch(...args),
  ) {}

  get currentSession(): SupabaseSession | null {
    return this.session;
  }

  private get base(): string {
    return normalizeUrl(this.config.url);
  }

  private async request(path: string, init: RequestInit, token?: string): Promise<Response> {
    const headers = new Headers(init.headers);
    headers.set('apikey', this.config.anonKey.trim());
    // La clave pública va solo en `apikey`. `Authorization` se reserva para el
    // token de la persona que ha iniciado sesión: las claves nuevas
    // («publishable», sb_publishable_…) no son un JWT y no deben enviarse ahí.
    if (token) headers.set('Authorization', `Bearer ${token}`);
    if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
    try {
      return await this.fetchImpl(`${this.base}${path}`, { ...init, headers });
    } catch {
      throw new SyncError('Sin conexión con el servidor. Se volverá a intentar automáticamente.', 'network');
    }
  }

  private storeSession(body: AuthResponse, fallbackEmail: string): SupabaseSession {
    if (!body.access_token || !body.refresh_token) {
      throw new SyncError('Respuesta de autenticación incompleta.', 'auth');
    }
    const session: SupabaseSession = {
      accessToken: body.access_token,
      refreshToken: body.refresh_token,
      expiresAt: Date.now() + (body.expires_in ?? 3600) * 1000,
      userId: body.user?.id ?? this.session?.userId ?? '',
      email: body.user?.email ?? this.session?.email ?? fallbackEmail,
    };
    this.session = session;
    this.onSession(session);
    return session;
  }

  /** Crea la cuenta. Devuelve la sesión, o null si hay que confirmar el correo antes de entrar. */
  async signUp(email: string, password: string): Promise<SupabaseSession | null> {
    const res = await this.request('/auth/v1/signup', { method: 'POST', body: JSON.stringify({ email, password }) });
    if (!res.ok) throw new SyncError(authMessage(await readError(res), res.status), 'auth');
    const body = (await res.json()) as AuthResponse;
    if (!body.access_token) return null;
    return this.storeSession(body, email);
  }

  async signIn(email: string, password: string): Promise<SupabaseSession> {
    const res = await this.request('/auth/v1/token?grant_type=password', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    if (!res.ok) throw new SyncError(authMessage(await readError(res), res.status), 'auth');
    return this.storeSession((await res.json()) as AuthResponse, email);
  }

  async signOut(): Promise<void> {
    const token = this.session?.accessToken;
    this.session = null;
    this.onSession(null);
    if (token) {
      try {
        await this.request('/auth/v1/logout', { method: 'POST' }, token);
      } catch {
        /* sin conexión: la sesión local ya está cerrada */
      }
    }
  }

  private async refresh(): Promise<SupabaseSession> {
    if (!this.session) throw new SyncError('Sesión no iniciada.', 'auth');
    if (!this.refreshing) {
      const current = this.session;
      this.refreshing = (async () => {
        const res = await this.request('/auth/v1/token?grant_type=refresh_token', {
          method: 'POST',
          body: JSON.stringify({ refresh_token: current.refreshToken }),
        });
        if (!res.ok) {
          const msg = await readError(res);
          if (res.status === 400 || res.status === 401 || res.status === 403) {
            this.session = null;
            this.onSession(null);
            throw new SyncError('La sesión ha caducado. Vuelve a iniciar sesión para seguir sincronizando.', 'auth');
          }
          throw new SyncError(authMessage(msg, res.status), 'server');
        }
        return this.storeSession((await res.json()) as AuthResponse, current.email);
      })().finally(() => {
        this.refreshing = null;
      });
    }
    return this.refreshing;
  }

  private async token(): Promise<string> {
    if (!this.session) throw new SyncError('Sesión no iniciada.', 'auth');
    if (this.session.expiresAt - Date.now() < 60_000) return (await this.refresh()).accessToken;
    return this.session.accessToken;
  }

  private async authed(path: string, init: RequestInit): Promise<Response> {
    let res = await this.request(path, init, await this.token());
    if (res.status === 401) res = await this.request(path, init, (await this.refresh()).accessToken);
    if (!res.ok) {
      const msg = await readError(res);
      if (res.status === 404 || /relation .* does not exist|could not find the (table|function)|schema cache|permission denied/i.test(msg)) {
        throw new SyncError(
          'Falta preparar la base de datos: ejecuta el archivo supabase/schema.sql en el editor SQL de tu proyecto.',
          'setup',
        );
      }
      throw new SyncError(`Error del servidor (${res.status}): ${msg}`, 'server');
    }
    return res;
  }

  async pull(since: string | null): Promise<RemoteRow[]> {
    const out: RemoteRow[] = [];
    const page = 500;
    for (let offset = 0; offset < 200_000; offset += page) {
      const params = new URLSearchParams({
        select: 'collection,id,data,deleted,client_updated_at,updated_at',
        order: 'updated_at.asc,collection.asc,id.asc',
        limit: String(page),
        offset: String(offset),
      });
      if (since) params.set('updated_at', `gt.${since}`);
      const res = await this.authed(`/rest/v1/planner_records?${params.toString()}`, { method: 'GET' });
      const rows = (await res.json()) as RemoteRow[];
      out.push(...rows);
      if (rows.length < page) break;
    }
    return out;
  }

  async push(rows: PushRow[]): Promise<void> {
    const batch = 200;
    for (let i = 0; i < rows.length; i += batch) {
      await this.authed('/rest/v1/rpc/planner_push', {
        method: 'POST',
        body: JSON.stringify({ rows: rows.slice(i, i + batch) }),
      });
    }
  }
}
