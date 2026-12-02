/** Pruebas de repeticiones (tareas y eventos recurrentes) y de recordatorios. */
import { describe, expect, it } from 'vitest';
import { describeRecurrence, nextOccurrence, occurrencesBetween } from './recurrence';
import { buildReminders } from './reminders';
import { defaultSettings, newCourse, newEvent, newExam, newSession, newTask } from '@/state/defaults';
import type { AppData } from '@/types';

const ms = (s: string) => new Date(s).getTime();

describe('repeticiones', () => {
  it('sin regla solo existe la fecha original', () => {
    expect(occurrencesBetween('2026-12-10', null, '2026-12-01', '2026-12-31')).toEqual(['2026-12-10']);
    expect(occurrencesBetween('2026-12-10', null, '2026-12-11', '2026-12-31')).toEqual([]);
  });

  it('diaria con intervalo, aunque la ventana empiece mucho después', () => {
    expect(occurrencesBetween('2026-01-01', { freq: 'daily', interval: 3, weekdays: [], until: null }, '2026-12-01', '2026-12-10')).toEqual([
      '2026-12-03',
      '2026-12-06',
      '2026-12-09',
    ]);
  });

  it('semanal en varios días (lunes = 1) y nunca antes del inicio', () => {
    // El 2 de diciembre de 2026 es miércoles: el lunes de esa semana queda fuera.
    const dates = occurrencesBetween('2026-12-02', { freq: 'weekly', interval: 1, weekdays: [1, 3, 5], until: null }, '2026-11-01', '2026-12-13');
    expect(dates).toEqual(['2026-12-02', '2026-12-04', '2026-12-07', '2026-12-09', '2026-12-11']);
  });

  it('cada dos semanas, con fecha final y excepciones', () => {
    const dates = occurrencesBetween(
      '2026-12-01',
      { freq: 'weekly', interval: 2, weekdays: [2], until: '2027-01-15' },
      '2026-12-01',
      '2027-03-01',
      ['2026-12-15'],
    );
    expect(dates).toEqual(['2026-12-01', '2026-12-29', '2027-01-12']);
  });

  it('semanal sin días indicados usa el día de la primera fecha', () => {
    expect(occurrencesBetween('2026-12-03', { freq: 'weekly', interval: 1, weekdays: [], until: null }, '2026-12-01', '2026-12-20')).toEqual([
      '2026-12-03',
      '2026-12-10',
      '2026-12-17',
    ]);
  });

  it('mensual el día 31 se ajusta al último día de los meses cortos', () => {
    const dates = occurrencesBetween('2027-01-31', { freq: 'monthly', interval: 1, weekdays: [], until: null }, '2027-01-01', '2027-05-31');
    expect(dates).toEqual(['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30', '2027-05-31']);
  });

  it('anual', () => {
    expect(occurrencesBetween('2024-02-29', { freq: 'yearly', interval: 1, weekdays: [], until: null }, '2025-01-01', '2028-12-31')).toEqual([
      '2025-02-28',
      '2026-02-28',
      '2027-02-28',
      '2028-02-29',
    ]);
  });

  it('siguiente repetición de una tarea', () => {
    const weekly = { freq: 'weekly' as const, interval: 1, weekdays: [1, 4], until: null };
    expect(nextOccurrence('2026-11-30', weekly, '2026-11-30')).toBe('2026-12-03');
    expect(nextOccurrence('2026-11-30', weekly, '2026-12-03')).toBe('2026-12-07');
    // Completada con retraso: la siguiente es la primera posterior a hoy.
    expect(nextOccurrence('2026-11-30', weekly, '2026-12-20')).toBe('2026-12-21');
    expect(nextOccurrence('2026-11-30', { freq: 'daily', interval: 1, weekdays: [], until: '2026-12-01' }, '2026-12-01')).toBeNull();
    expect(nextOccurrence('2026-01-31', { freq: 'monthly', interval: 1, weekdays: [], until: null }, '2026-01-31')).toBe('2026-02-28');
  });

  it('descripción en español', () => {
    expect(describeRecurrence(null)).toBe('No se repite');
    expect(describeRecurrence({ freq: 'daily', interval: 1, weekdays: [], until: null })).toBe('Cada día');
    expect(describeRecurrence({ freq: 'weekly', interval: 2, weekdays: [1, 4], until: null })).toMatch(/^Cada 2 semanas \(.+ y .+\)$/);
    expect(describeRecurrence({ freq: 'monthly', interval: 3, weekdays: [], until: '2027-06-20' })).toMatch(/^Cada 3 meses, hasta el 20 jun\.? 2027$/);
  });
});

function emptyData(): AppData {
  const course = newCourse({ id: 'c1' });
  return {
    courses: [course],
    subjects: [],
    tasks: [],
    events: [],
    exams: [],
    sessions: [],
    logs: [],
    grades: [],
    settings: { ...defaultSettings(), activeCourseId: course.id },
  };
}

describe('recordatorios', () => {
  it('examen con hora: un día antes y una hora antes', () => {
    const data = emptyData();
    data.exams.push(
      newExam({
        id: 'e1',
        title: 'Química',
        date: '2026-12-15',
        time: '10:00',
        reminders: [
          { id: 'a', offsetMin: 1440, at: null },
          { id: 'b', offsetMin: 60, at: null },
        ],
      }),
    );
    const all = buildReminders(data, ms('2026-12-01T00:00'), ms('2026-12-31T00:00')).filter((r) => r.kind === 'exam');
    expect(all.map((r) => new Date(r.at).toISOString())).toEqual([new Date('2026-12-14T10:00').toISOString(), new Date('2026-12-15T09:00').toISOString()]);
    expect(all[0].title).toBe('Examen: Química');
    expect(all[0].body).toContain('Mañana a las 10:00');
    expect(all[1].body).toContain('Hoy a las 10:00');
    // Fuera de la ventana no hay nada.
    expect(buildReminders(data, ms('2026-12-14T10:01'), ms('2026-12-15T08:59')).filter((r) => r.kind === 'exam')).toHaveLength(0);
  });

  it('sin hora se usa la hora de referencia, y las tareas hechas no avisan', () => {
    const data = emptyData();
    data.settings.notifications.allDayTime = '09:00';
    data.tasks.push(
      newTask({ id: 't1', title: 'Redacción', dueDate: '2026-12-10', reminders: [{ id: 'a', offsetMin: 1440, at: null }] }),
      newTask({ id: 't2', title: 'Hecha', dueDate: '2026-12-10', status: 'done', reminders: [{ id: 'a', offsetMin: 1440, at: null }] }),
      newTask({ id: 't3', title: 'Sin fecha', reminders: [{ id: 'a', offsetMin: 60, at: null }] }),
    );
    const due = buildReminders(data, ms('2026-12-09T00:00'), ms('2026-12-09T23:59')).filter((r) => r.kind === 'task');
    expect(due).toHaveLength(1);
    expect(due[0].at).toBe(ms('2026-12-09T09:00'));
    expect(due[0].body).toContain('Vence mañana');
  });

  it('recordatorio en una fecha y hora concretas', () => {
    const data = emptyData();
    data.tasks.push(newTask({ id: 't1', title: 'Trabajo', dueDate: '2026-12-20', reminders: [{ id: 'a', offsetMin: null, at: '2026-12-05T18:30' }] }));
    const due = buildReminders(data, ms('2026-12-05T00:00'), ms('2026-12-06T00:00')).filter((r) => r.kind === 'task');
    expect(due.map((r) => r.at)).toEqual([ms('2026-12-05T18:30')]);
  });

  it('eventos repetidos: un aviso por cada repetición, con clave distinta, salvo las excepciones', () => {
    const data = emptyData();
    data.events.push(
      newEvent({
        id: 'v1',
        title: 'Inglés',
        date: '2026-12-01',
        allDay: false,
        startTime: '17:00',
        endTime: '18:00',
        recurrence: { freq: 'weekly', interval: 1, weekdays: [2], until: null },
        exceptions: ['2026-12-15'],
        reminders: [{ id: 'a', offsetMin: 30, at: null }],
      }),
    );
    const due = buildReminders(data, ms('2026-12-01T00:00'), ms('2026-12-23T00:00')).filter((r) => r.kind === 'event');
    expect(due.map((r) => r.at)).toEqual([ms('2026-12-01T16:30'), ms('2026-12-08T16:30'), ms('2026-12-22T16:30')]);
    expect(new Set(due.map((r) => r.key)).size).toBe(3);
  });

  it('un aviso con antelación larga se encuentra aunque el evento quede fuera de la ventana', () => {
    const data = emptyData();
    data.events.push(newEvent({ id: 'v1', title: 'Viaje', date: '2026-12-20', allDay: true, reminders: [{ id: 'a', offsetMin: 7 * 1440, at: null }] }));
    const due = buildReminders(data, ms('2026-12-13T00:00'), ms('2026-12-13T23:59')).filter((r) => r.kind === 'event');
    expect(due).toHaveLength(1);
    expect(due[0].body).toContain('En 7 días');
  });

  it('sesiones de estudio: solo las planificadas con hora', () => {
    const data = emptyData();
    data.settings.notifications.sessions = { enabled: true, offsets: [10] };
    data.sessions.push(
      newSession({ id: 's1', title: 'Tema 3', date: '2026-12-02', startTime: '17:00', durationMin: 50 }),
      newSession({ id: 's2', title: 'Hecha', date: '2026-12-02', startTime: '18:00', durationMin: 50, status: 'done' }),
      newSession({ id: 's3', title: 'Sin hora', date: '2026-12-02', startTime: null, durationMin: 50 }),
    );
    const due = buildReminders(data, ms('2026-12-02T00:00'), ms('2026-12-02T23:59')).filter((r) => r.kind === 'session');
    expect(due.map((r) => [r.at, r.title])).toEqual([[ms('2026-12-02T16:50'), 'Sesión de estudio: Tema 3']]);
  });

  it('resumen diario y tareas atrasadas, y se pueden desactivar por tipo', () => {
    const data = emptyData();
    const n = data.settings.notifications;
    n.overdue = { enabled: true, time: '16:00' };
    n.dailyPlan = { enabled: true, time: '08:00' };
    data.tasks.push(newTask({ id: 't1', title: 'Atrasada', dueDate: '2026-11-28' }), newTask({ id: 't2', title: 'De hoy', dueDate: '2026-12-02' }));
    data.sessions.push(newSession({ id: 's1', title: 'Tema 1', date: '2026-12-02', startTime: '17:00', durationMin: 90 }));
    const day = buildReminders(data, ms('2026-12-02T00:00'), ms('2026-12-02T23:59'));
    const overdue = day.find((r) => r.kind === 'overdue')!;
    expect(overdue.at).toBe(ms('2026-12-02T16:00'));
    expect(overdue.title).toBe('Tienes 1 tarea atrasada');
    const daily = day.find((r) => r.kind === 'daily')!;
    expect(daily.at).toBe(ms('2026-12-02T08:00'));
    expect(daily.body).toContain('1 tarea para hoy');
    expect(daily.body).toContain('1 sesión');

    n.overdue.enabled = false;
    n.dailyPlan.enabled = false;
    n.sessions.enabled = false;
    expect(buildReminders(data, ms('2026-12-02T00:00'), ms('2026-12-02T23:59'))).toHaveLength(0);
  });
});
