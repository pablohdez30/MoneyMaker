/** Pruebas de copia de seguridad: exportar, validar, restaurar, combinar y borrar. */
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

async function boot() {
  vi.resetModules();
  globalThis.indexedDB = new IDBFactory();
  const store = await import('@/state/store');
  const actions = await import('@/state/actions');
  const defaults = await import('@/state/defaults');
  const backup = await import('./backup');
  const db = await import('@/db/db');
  await store.initStore();
  await store.flushWrites();
  return { store, actions, defaults, backup, db };
}

let now = Date.parse('2026-03-10T10:00:00');
const tick = (ms = 1000) => {
  now += ms;
  vi.setSystemTime(now);
};

beforeEach(() => {
  vi.stubGlobal('BroadcastChannel', undefined);
  vi.useFakeTimers({ toFake: ['Date'] });
  now = Date.parse('2026-03-10T10:00:00');
  vi.setSystemTime(now);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function seeded() {
  const app = await boot();
  const course = app.store.getData().courses[0];
  tick();
  app.actions.saveSubject(app.defaults.newSubject(course, { id: 'mat', name: 'Matemáticas' }));
  app.actions.saveTask(app.defaults.newTask({ id: 't1', title: 'Ejercicios', subjectId: 'mat' }));
  app.actions.saveGrade(app.defaults.newGrade({ id: 'g1', subjectId: 'mat', periodId: course.periods[0].id, name: 'Parcial', score: 7.5 }));
  app.actions.updateSettings({ userName: 'Ana' });
  await app.store.flushWrites();
  return app;
}

describe('copia de seguridad', () => {
  it('rechaza archivos que no son una copia de Aula', async () => {
    const { backup } = await boot();
    expect(backup.parseBackup('esto no es json').ok).toBe(false);
    expect(backup.parseBackup('{"foo":1}').ok).toBe(false);
    expect(backup.parseBackup(JSON.stringify({ app: 'aula', format: 99, data: {} })).ok).toBe(false);
    expect(backup.parseBackup(JSON.stringify({ app: 'aula', format: 1, data: {} })).ok).toBe(false);
  });

  it('exportar y restaurar en otro dispositivo reproduce exactamente los datos', async () => {
    const a = await seeded();
    const json = JSON.stringify(await a.backup.buildBackup(true));
    const before = a.store.getData();

    const b = await boot();
    const parsed = b.backup.parseBackup(json);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.summary.counts.subjects).toBe(1);
    expect(parsed.summary.counts.tasks).toBe(1);
    expect(parsed.summary.counts.grades).toBe(1);

    tick();
    await b.backup.restoreBackup(parsed.backup, 'replace');
    const d = b.store.getData();
    expect(d.subjects.map((s) => s.name)).toEqual(['Matemáticas']);
    expect(d.tasks.map((t) => t.title)).toEqual(['Ejercicios']);
    expect(d.grades[0].score).toBe(7.5);
    expect(d.settings.userName).toBe('Ana');
    expect(d.courses.map((c) => c.id)).toEqual(before.courses.map((c) => c.id));
    expect(d.settings.activeCourseId).toBe(before.settings.activeCourseId);
    // Lo restaurado queda pendiente de sincronizar.
    expect((await b.db.getDirtyRows()).length).toBeGreaterThan(0);
  });

  it('«Sustituir» elimina lo que no está en la copia y deja una copia automática', async () => {
    const a = await seeded();
    const json = JSON.stringify(await a.backup.buildBackup(false));
    tick();
    a.actions.saveTask(a.defaults.newTask({ id: 't2', title: 'Creada después de la copia' }));
    a.actions.saveTask({ ...a.store.getData().tasks.find((t) => t.id === 't1')!, title: 'Editada después' });
    await a.store.flushWrites();

    const parsed = a.backup.parseBackup(json);
    if (!parsed.ok) throw new Error(parsed.error);
    tick();
    await a.backup.restoreBackup(parsed.backup, 'replace');
    expect(a.store.getData().tasks.map((t) => [t.id, t.title])).toEqual([['t1', 'Ejercicios']]);

    // Y se puede deshacer con la copia automática.
    const snaps = await a.db.snapshotList();
    expect(snaps).toHaveLength(1);
    tick();
    expect(await a.backup.restoreSnapshot(snaps[0].id)).toBe(true);
    const titles = Object.fromEntries(a.store.getData().tasks.map((t) => [t.id, t.title]));
    expect(titles).toEqual({ t1: 'Editada después', t2: 'Creada después de la copia' });
  });

  it('«Combinar» no borra nada y conserva la versión más reciente', async () => {
    const a = await seeded();
    const json = JSON.stringify(await a.backup.buildBackup(false));
    tick();
    a.actions.saveTask(a.defaults.newTask({ id: 't2', title: 'Nueva' }));
    a.actions.saveTask({ ...a.store.getData().tasks.find((t) => t.id === 't1')!, title: 'Más reciente que la copia' });
    a.actions.deleteGrade('g1');
    await a.store.flushWrites();

    const parsed = a.backup.parseBackup(json);
    if (!parsed.ok) throw new Error(parsed.error);
    tick();
    await a.backup.restoreBackup(parsed.backup, 'merge');
    const d = a.store.getData();
    const titles = Object.fromEntries(d.tasks.map((t) => [t.id, t.title]));
    expect(titles).toEqual({ t1: 'Más reciente que la copia', t2: 'Nueva' });
    // La nota se borró DESPUÉS de hacer la copia: el borrado (más reciente) se respeta.
    expect(d.grades).toHaveLength(0);
  });

  it('«Borrar todo» deja la app vacía, con un curso nuevo, y se puede recuperar', async () => {
    const a = await seeded();
    tick();
    await a.backup.wipeAllData();
    let d = a.store.getData();
    expect(d.subjects).toHaveLength(0);
    expect(d.tasks).toHaveLength(0);
    expect(d.grades).toHaveLength(0);
    expect(d.courses).toHaveLength(1);
    expect(d.settings.activeCourseId).toBe(d.courses[0].id);

    const snaps = await a.db.snapshotList();
    expect(snaps).toHaveLength(1);
    tick();
    await a.backup.restoreSnapshot(snaps[0].id);
    d = a.store.getData();
    expect(d.subjects.map((s) => s.name)).toEqual(['Matemáticas']);
    expect(d.tasks).toHaveLength(1);
    expect(d.grades).toHaveLength(1);
    expect(d.settings.userName).toBe('Ana');
  });
});
