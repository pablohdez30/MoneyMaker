/**
 * Pruebas de persistencia y sincronización con un servidor simulado que se
 * comporta igual que `supabase/schema.sql` (solo acepta la versión más
 * reciente de cada registro). Cada «dispositivo» tiene su propia base de datos
 * IndexedDB (simulada) y su propia copia de los módulos de la app.
 */
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PushRow, Remote, RemoteRow } from './supabase';

class FakeRemote implements Remote {
  rows = new Map<string, RemoteRow>();
  private clock = Date.parse('2026-01-01T00:00:00Z');
  failPush = false;
  onPush: (() => void) | null = null;

  async pull(since: string | null): Promise<RemoteRow[]> {
    return [...this.rows.values()]
      .filter((r) => !since || r.updated_at > since)
      .sort((a, b) => a.updated_at.localeCompare(b.updated_at))
      .map((r) => structuredClone(r));
  }

  async push(rows: PushRow[]): Promise<void> {
    if (this.failPush) throw new Error('sin conexión');
    this.onPush?.();
    for (const r of rows) {
      const key = `${r.collection}|${r.id}`;
      const current = this.rows.get(key);
      if (current && current.client_updated_at >= r.client_updated_at) continue;
      this.clock += 60_000;
      this.rows.set(key, { ...structuredClone(r), updated_at: new Date(this.clock).toISOString() });
    }
  }
}

async function loadModules() {
  vi.resetModules();
  const store = await import('@/state/store');
  const actions = await import('@/state/actions');
  const defaults = await import('@/state/defaults');
  const engine = await import('./engine');
  const db = await import('@/db/db');
  await store.initStore();
  await store.flushWrites();
  return { store, actions, defaults, engine, db };
}

/** Un dispositivo nuevo, con su almacenamiento vacío. */
async function makeDevice() {
  const idb = new IDBFactory();
  globalThis.indexedDB = idb;
  let mods = await loadModules();
  let cursor: string | null = null;
  let firstSync = true;
  return {
    get store() {
      return mods.store;
    },
    get actions() {
      return mods.actions;
    },
    get defaults() {
      return mods.defaults;
    },
    get db() {
      return mods.db;
    },
    data: () => mods.store.getData(),
    /** Sincroniza (la primera vez, como al iniciar sesión: se sube todo). */
    async sync(remote: Remote) {
      if (firstSync) {
        await mods.store.flushWrites();
        await mods.db.markAllDirty();
      }
      const result = await mods.engine.syncOnce(remote, cursor, { adoptSettings: firstSync });
      firstSync = false;
      cursor = result.cursor;
      return result;
    },
    /** Cierra y vuelve a abrir la app conservando el almacenamiento. */
    async restart() {
      await mods.store.flushWrites();
      await mods.db.closeDB();
      globalThis.indexedDB = idb;
      mods = await loadModules();
    },
  };
}

let now = Date.parse('2026-03-10T10:00:00');
const tick = (ms = 1000) => {
  now += ms;
  vi.setSystemTime(now);
};

beforeEach(() => {
  // Sin BroadcastChannel: cada dispositivo de la prueba es un proceso distinto.
  vi.stubGlobal('BroadcastChannel', undefined);
  vi.useFakeTimers({ toFake: ['Date'] });
  now = Date.parse('2026-03-10T10:00:00');
  vi.setSystemTime(now);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('persistencia en el dispositivo', () => {
  it('conserva los datos y los borrados al cerrar y volver a abrir la app', async () => {
    const a = await makeDevice();
    const course = a.data().courses[0];
    expect(course).toBeTruthy();
    tick();
    a.actions.saveSubject(a.defaults.newSubject(course, { id: 'mat', name: 'Matemáticas' }));
    a.actions.saveTask(a.defaults.newTask({ id: 't1', title: 'Ejercicios', subjectId: 'mat' }));
    a.actions.saveTask(a.defaults.newTask({ id: 't2', title: 'Borrar esta' }));
    tick();
    a.actions.deleteTask('t2');
    a.actions.updateSettings({ userName: 'Ana', theme: 'dark' });

    await a.restart();

    const d = a.data();
    expect(d.subjects.map((s) => s.name)).toEqual(['Matemáticas']);
    expect(d.tasks.map((t) => t.id)).toEqual(['t1']);
    expect(d.settings.userName).toBe('Ana');
    expect(d.settings.theme).toBe('dark');
    expect(d.courses).toHaveLength(1);
    expect(d.settings.activeCourseId).toBe(course.id);
  });

  it('no pierde los cambios hechos justo antes de cerrar', async () => {
    const a = await makeDevice();
    tick();
    for (let i = 0; i < 50; i++) a.actions.saveTask(a.defaults.newTask({ id: `t${i}`, title: `Tarea ${i}` }));
    a.actions.reorderTasks(Array.from({ length: 50 }, (_, i) => `t${49 - i}`));
    await a.restart();
    const tasks = [...a.data().tasks].sort((x, y) => x.order - y.order);
    expect(tasks).toHaveLength(50);
    expect(tasks[0].id).toBe('t49');
    expect(tasks[49].id).toBe('t0');
  });
});

describe('sincronización entre dispositivos', () => {
  it('un dispositivo nuevo recibe todo y sus valores por defecto no pisan los datos reales', async () => {
    const remote = new FakeRemote();
    const a = await makeDevice();
    const course = a.data().courses[0];
    tick();
    a.actions.saveCourse({ ...course, name: '2.º de Bachillerato', passMark: 5 });
    a.actions.saveSubject(a.defaults.newSubject(course, { id: 'mat', name: 'Matemáticas' }));
    a.actions.saveTask(a.defaults.newTask({ id: 't1', title: 'Ejercicios', subjectId: 'mat' }));
    a.actions.updateSettings({ userName: 'Ana', planner: { ...a.data().settings.planner, maxDailyMin: 300 } });
    await a.sync(remote);

    // El iPad se configura más tarde (sus ajustes son más recientes) y después inicia sesión.
    tick(3_600_000);
    const b = await makeDevice();
    tick();
    b.actions.updateSettings({ userName: '', onboarded: true });
    // Son dos dispositivos de verdad independientes: el segundo empieza vacío.
    expect(b.store).not.toBe(a.store);
    expect(b.data().tasks).toHaveLength(0);
    expect(b.data().subjects).toHaveLength(0);
    expect(b.data().courses[0].name).not.toBe('2.º de Bachillerato');
    await b.sync(remote);

    const d = b.data();
    expect(d.courses).toHaveLength(1);
    expect(d.courses[0].name).toBe('2.º de Bachillerato');
    expect(d.subjects.map((s) => s.name)).toEqual(['Matemáticas']);
    expect(d.tasks.map((t) => t.title)).toEqual(['Ejercicios']);
    // Los ajustes de la cuenta se adoptan en la primera sincronización.
    expect(d.settings.userName).toBe('Ana');
    expect(d.settings.planner.maxDailyMin).toBe(300);

    // Y el primer dispositivo no pierde nada al volver a sincronizar.
    tick();
    await a.sync(remote);
    expect(a.data().courses[0].name).toBe('2.º de Bachillerato');
    expect(a.data().settings.userName).toBe('Ana');
    expect(a.data().tasks).toHaveLength(1);
  });

  it('gana la última modificación, registro a registro', async () => {
    const remote = new FakeRemote();
    const a = await makeDevice();
    tick();
    a.actions.saveTask(a.defaults.newTask({ id: 't1', title: 'Original 1' }));
    a.actions.saveTask(a.defaults.newTask({ id: 't2', title: 'Original 2' }));
    await a.sync(remote);
    const b = await makeDevice();
    await b.sync(remote);
    expect(b.data().tasks).toHaveLength(2);

    // Sin conexión: cada dispositivo edita una cosa; t1 se edita en los dos.
    tick();
    a.actions.saveTask({ ...a.data().tasks.find((t) => t.id === 't1')!, title: 'Editada en el móvil' });
    a.actions.saveTask({ ...a.data().tasks.find((t) => t.id === 't2')!, title: 'Solo en el móvil' });
    tick();
    b.actions.saveTask({ ...b.data().tasks.find((t) => t.id === 't1')!, title: 'Editada en el iPad (más tarde)' });
    b.actions.saveTask(b.defaults.newTask({ id: 't3', title: 'Nueva en el iPad' }));

    tick();
    await a.sync(remote);
    await b.sync(remote);
    await a.sync(remote);

    for (const dev of [a, b]) {
      const titles = Object.fromEntries(dev.data().tasks.map((t) => [t.id, t.title]));
      expect(titles).toEqual({
        t1: 'Editada en el iPad (más tarde)',
        t2: 'Solo en el móvil',
        t3: 'Nueva en el iPad',
      });
    }
  });

  it('los borrados se propagan y una edición anterior no los resucita', async () => {
    const remote = new FakeRemote();
    const a = await makeDevice();
    tick();
    a.actions.saveTask(a.defaults.newTask({ id: 't1', title: 'Tarea' }));
    a.actions.saveTask(a.defaults.newTask({ id: 't2', title: 'Otra' }));
    await a.sync(remote);
    const b = await makeDevice();
    await b.sync(remote);

    tick();
    b.actions.saveTask({ ...b.data().tasks.find((t) => t.id === 't1')!, title: 'Edición antigua en el iPad' });
    tick();
    a.actions.deleteTask('t1');
    tick();
    await a.sync(remote);
    await b.sync(remote);
    await a.sync(remote);

    expect(a.data().tasks.map((t) => t.id)).toEqual(['t2']);
    expect(b.data().tasks.map((t) => t.id)).toEqual(['t2']);

    // Tras reiniciar, el borrado sigue aplicado.
    await b.restart();
    expect(b.data().tasks.map((t) => t.id)).toEqual(['t2']);
  });

  it('los cambios hechos sin conexión se guardan y se suben cuando vuelve la red', async () => {
    const remote = new FakeRemote();
    const a = await makeDevice();
    await a.sync(remote);
    const b = await makeDevice();
    await b.sync(remote);

    tick();
    a.actions.saveTask(a.defaults.newTask({ id: 'offline', title: 'Creada sin conexión' }));
    remote.failPush = true;
    await expect(a.sync(remote)).rejects.toThrow();
    expect((await a.db.getDirtyRows()).some((r) => r.id === 'offline')).toBe(true);

    // Se cierra la app antes de recuperar la conexión: el cambio sigue pendiente.
    await a.restart();
    expect(a.data().tasks.map((t) => t.id)).toContain('offline');
    expect((await a.db.getDirtyRows()).some((r) => r.id === 'offline')).toBe(true);

    remote.failPush = false;
    tick();
    await a.sync(remote);
    expect(await a.db.getDirtyRows()).toHaveLength(0);
    await b.sync(remote);
    expect(b.data().tasks.map((t) => t.title)).toContain('Creada sin conexión');
  });

  it('una edición hecha mientras se sincroniza no se pierde', async () => {
    const remote = new FakeRemote();
    const a = await makeDevice();
    tick();
    a.actions.saveTask(a.defaults.newTask({ id: 't1', title: 'Versión 1' }));
    remote.onPush = () => {
      remote.onPush = null;
      tick();
      a.actions.saveTask({ ...a.data().tasks[0], title: 'Versión 2 (durante la subida)' });
    };
    await a.sync(remote);
    await a.store.flushWrites();
    // La versión nueva sigue pendiente y se sube en la siguiente pasada.
    expect((await a.db.getDirtyRows()).map((r) => r.id)).toContain('t1');
    await a.sync(remote);
    const b = await makeDevice();
    await b.sync(remote);
    expect(b.data().tasks[0].title).toBe('Versión 2 (durante la subida)');
  });

  it('sincronizar dos veces sin cambios no mueve nada', async () => {
    const remote = new FakeRemote();
    const a = await makeDevice();
    tick();
    a.actions.saveTask(a.defaults.newTask({ id: 't1', title: 'Tarea' }));
    await a.sync(remote);
    const again = await a.sync(remote);
    expect(again.pushed).toBe(0);
    expect(again.applied).toBe(0);
  });
});
