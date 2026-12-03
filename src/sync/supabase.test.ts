/** Pruebas del cliente de Supabase contra un servidor HTTP simulado. */
import { describe, expect, it } from 'vitest';
import { SupabaseClient, SyncError, normalizeUrl, validateConfig, type SupabaseSession } from './supabase';

interface Call {
  url: string;
  method: string;
  headers: Headers;
  body: unknown;
}

function fakeServer(handler: (call: Call) => { status?: number; json?: unknown }) {
  const calls: Call[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const call: Call = {
      url: String(input),
      method: init?.method ?? 'GET',
      headers: new Headers(init?.headers),
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
    };
    calls.push(call);
    const { status = 200, json = {} } = handler(call);
    return new Response(JSON.stringify(json), { status, headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch;
  return { calls, fetchImpl };
}

const config = { url: 'abcdefgh.supabase.co/', anonKey: 'sb_publishable_0123456789abcdefghij' };
const authBody = (n: number) => ({
  access_token: `token-${n}`,
  refresh_token: `refresh-${n}`,
  expires_in: 3600,
  user: { id: 'user-1', email: 'ana@example.com' },
});

describe('cliente de Supabase', () => {
  it('normaliza y valida la configuración', () => {
    expect(normalizeUrl(' abcdefgh.supabase.co// ')).toBe('https://abcdefgh.supabase.co');
    expect(validateConfig(config)).toBeNull();
    expect(validateConfig({ url: 'http://abcdefgh.supabase.co', anonKey: config.anonKey })).toMatch(/https/);
    expect(validateConfig({ url: config.url, anonKey: 'corta' })).toMatch(/clave/i);
  });

  it('al iniciar sesión envía la clave pública solo en «apikey» y guarda la sesión', async () => {
    const server = fakeServer(() => ({ json: authBody(1) }));
    const saved: (SupabaseSession | null)[] = [];
    const client = new SupabaseClient(config, null, (s) => saved.push(s), server.fetchImpl);
    const session = await client.signIn('ana@example.com', 'secreta');

    const call = server.calls[0];
    expect(call.url).toBe('https://abcdefgh.supabase.co/auth/v1/token?grant_type=password');
    expect(call.method).toBe('POST');
    expect(call.headers.get('apikey')).toBe(config.anonKey);
    expect(call.headers.has('Authorization')).toBe(false);
    expect(call.body).toEqual({ email: 'ana@example.com', password: 'secreta' });
    expect(session.accessToken).toBe('token-1');
    expect(saved).toEqual([session]);
  });

  it('traduce los errores de acceso y avisa si hay que confirmar el correo', async () => {
    const bad = fakeServer(() => ({ status: 400, json: { error_code: 'invalid_credentials', msg: 'Invalid login credentials' } }));
    const client = new SupabaseClient(config, null, () => {}, bad.fetchImpl);
    await expect(client.signIn('a@b.c', 'x')).rejects.toThrow('Correo o contraseña incorrectos.');

    // Registro con confirmación de correo activada: no devuelve sesión.
    const pending = fakeServer(() => ({ json: { id: 'user-1', email: 'a@b.c' } }));
    const client2 = new SupabaseClient(config, null, () => {}, pending.fetchImpl);
    expect(await client2.signUp('a@b.c', 'secreta')).toBeNull();
  });

  it('descarga por páginas con el token de la persona y a partir del cursor', async () => {
    const row = (i: number) => ({ collection: 'tasks', id: `t${i}`, data: {}, deleted: false, client_updated_at: i, updated_at: '2026-12-01T10:00:00Z' });
    const server = fakeServer((call) => {
      const offset = Number(new URL(call.url).searchParams.get('offset'));
      return { json: offset === 0 ? Array.from({ length: 500 }, (_, i) => row(i)) : [row(500), row(501)] };
    });
    const session: SupabaseSession = { accessToken: 'token-1', refreshToken: 'refresh-1', expiresAt: Date.now() + 3600_000, userId: 'user-1', email: 'a@b.c' };
    const client = new SupabaseClient(config, session, () => {}, server.fetchImpl);
    const rows = await client.pull('2026-11-30T00:00:00Z');

    expect(rows).toHaveLength(502);
    expect(server.calls).toHaveLength(2);
    const first = new URL(server.calls[0].url);
    expect(first.pathname).toBe('/rest/v1/planner_records');
    expect(first.searchParams.get('updated_at')).toBe('gt.2026-11-30T00:00:00Z');
    expect(server.calls[0].headers.get('Authorization')).toBe('Bearer token-1');
    expect(server.calls[0].headers.get('apikey')).toBe(config.anonKey);
  });

  it('sube los cambios en lotes mediante la función planner_push', async () => {
    const server = fakeServer(() => ({ json: 200 }));
    const session: SupabaseSession = { accessToken: 'token-1', refreshToken: 'refresh-1', expiresAt: Date.now() + 3600_000, userId: 'user-1', email: 'a@b.c' };
    const client = new SupabaseClient(config, session, () => {}, server.fetchImpl);
    await client.push(Array.from({ length: 450 }, (_, i) => ({ collection: 'tasks', id: `t${i}`, data: { id: `t${i}` }, deleted: false, client_updated_at: i })));
    expect(server.calls.map((c) => new URL(c.url).pathname)).toEqual(Array(3).fill('/rest/v1/rpc/planner_push'));
    expect(server.calls.map((c) => (c.body as { rows: unknown[] }).rows.length)).toEqual([200, 200, 50]);
  });

  it('renueva la sesión cuando está caducada o el servidor responde 401', async () => {
    let n = 1;
    const server = fakeServer((call) => {
      if (call.url.includes('grant_type=refresh_token')) return { json: authBody(++n) };
      if (call.headers.get('Authorization') === 'Bearer token-1') return { status: 401, json: { message: 'JWT expired' } };
      return { json: [] };
    });
    const saved: (SupabaseSession | null)[] = [];
    // Caducada según el reloj: se renueva antes de pedir nada.
    const expired: SupabaseSession = { accessToken: 'token-1', refreshToken: 'refresh-1', expiresAt: Date.now() - 1000, userId: 'user-1', email: 'a@b.c' };
    const client = new SupabaseClient(config, expired, (s) => saved.push(s), server.fetchImpl);
    await client.pull(null);
    expect(server.calls[0].url).toContain('grant_type=refresh_token');
    expect(server.calls[0].body).toEqual({ refresh_token: 'refresh-1' });
    expect(server.calls[0].headers.has('Authorization')).toBe(false);
    expect(server.calls[1].headers.get('Authorization')).toBe('Bearer token-2');
    expect(saved.at(-1)?.refreshToken).toBe('refresh-2');

    // Vigente según el reloj pero rechazada por el servidor: se renueva y se repite la petición.
    const stale: SupabaseSession = { accessToken: 'token-1', refreshToken: 'refresh-9', expiresAt: Date.now() + 3600_000, userId: 'user-1', email: 'a@b.c' };
    const server2 = fakeServer((call) => {
      if (call.url.includes('grant_type=refresh_token')) return { json: authBody(5) };
      if (call.headers.get('Authorization') === 'Bearer token-1') return { status: 401, json: { message: 'JWT expired' } };
      return { json: [] };
    });
    const client2 = new SupabaseClient(config, stale, () => {}, server2.fetchImpl);
    await client2.pull(null);
    expect(server2.calls.map((c) => c.headers.get('Authorization'))).toEqual(['Bearer token-1', null, 'Bearer token-5']);
  });

  it('si la sesión ya no se puede renovar, la cierra y lo explica', async () => {
    const server = fakeServer(() => ({ status: 400, json: { error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' } }));
    const saved: (SupabaseSession | null)[] = [];
    const expired: SupabaseSession = { accessToken: 'token-1', refreshToken: 'refresh-1', expiresAt: Date.now() - 1000, userId: 'user-1', email: 'a@b.c' };
    const client = new SupabaseClient(config, expired, (s) => saved.push(s), server.fetchImpl);
    await expect(client.pull(null)).rejects.toMatchObject({ code: 'auth' });
    expect(saved).toEqual([null]);
    expect(client.currentSession).toBeNull();
  });

  it('distingue «falta preparar la base de datos» de otros errores', async () => {
    const session: SupabaseSession = { accessToken: 'token-1', refreshToken: 'refresh-1', expiresAt: Date.now() + 3600_000, userId: 'user-1', email: 'a@b.c' };
    const missing = fakeServer(() => ({ status: 404, json: { code: 'PGRST205', message: "Could not find the table 'public.planner_records' in the schema cache" } }));
    await expect(new SupabaseClient(config, session, () => {}, missing.fetchImpl).pull(null)).rejects.toMatchObject({ code: 'setup' });

    const denied = fakeServer(() => ({ status: 403, json: { code: '42501', message: 'permission denied for table planner_records' } }));
    await expect(new SupabaseClient(config, session, () => {}, denied.fetchImpl).pull(null)).rejects.toMatchObject({ code: 'setup' });

    const broken = fakeServer(() => ({ status: 500, json: { message: 'boom' } }));
    await expect(new SupabaseClient(config, session, () => {}, broken.fetchImpl).pull(null)).rejects.toMatchObject({ code: 'server' });

    const offline = (async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof fetch;
    const err = await new SupabaseClient(config, session, () => {}, offline).pull(null).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SyncError);
    expect((err as SyncError).code).toBe('network');
  });
});
