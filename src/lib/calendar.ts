/**
 * Calendario: reúne en una sola lista todo lo que tiene fecha (eventos, clases,
 * exámenes, tareas y sesiones de estudio). El calendario no guarda copias: cada
 * entrada apunta al registro original, así que mover algo aquí lo cambia en
 * toda la aplicación.
 */
import { isoWeekday, minToTime, timeToMin, dateRange } from './dates';
import { occurrencesBetween } from './recurrence';
import type { AppData, HHMM, ID, ISODate } from '@/types';

export type EntryType =
  | 'exam'
  | 'task'
  | 'assignment'
  | 'delivery'
  | 'class'
  | 'study'
  | 'personal'
  | 'event'
  | 'other';

export interface CalEntry {
  /** Único por ocurrencia (sirve de `key` en React). */
  key: string;
  source: 'event' | 'task' | 'exam' | 'session' | 'class';
  /** Id del registro original (en las clases, el de la asignatura). */
  refId: ID;
  type: EntryType;
  title: string;
  date: ISODate;
  start: HHMM | null;
  end: HHMM | null;
  allDay: boolean;
  color: string;
  subjectId: ID | null;
  done: boolean;
  /** Se puede arrastrar a otro día u hora. */
  movable: boolean;
  recurring: boolean;
  location: string;
}

export const ENTRY_TYPES: { id: EntryType; label: string; plural: string; color: string }[] = [
  { id: 'exam', label: 'Examen', plural: 'Exámenes', color: '#e5484d' },
  { id: 'assignment', label: 'Trabajo', plural: 'Trabajos', color: '#e8590c' },
  { id: 'delivery', label: 'Entrega', plural: 'Entregas', color: '#d9a000' },
  { id: 'task', label: 'Tarea', plural: 'Tareas', color: '#3b82f6' },
  { id: 'class', label: 'Clase', plural: 'Clases', color: '#64748b' },
  { id: 'study', label: 'Sesión de estudio', plural: 'Sesiones de estudio', color: '#2f9e6b' },
  { id: 'personal', label: 'Actividad personal', plural: 'Actividades personales', color: '#8e4ec6' },
  { id: 'event', label: 'Evento', plural: 'Eventos', color: '#0f9aa8' },
  { id: 'other', label: 'Otro', plural: 'Otros', color: '#a1785a' },
];

export function entryTypeInfo(type: EntryType) {
  return ENTRY_TYPES.find((t) => t.id === type) ?? ENTRY_TYPES[ENTRY_TYPES.length - 1];
}

function addMin(start: HHMM, minutes: number): HHMM {
  return minToTime(Math.min(24 * 60 - 1, timeToMin(start) + minutes));
}

export interface EntryOptions {
  hiddenTypes?: string[];
  /** Mostrar también las tareas ya completadas (por defecto sí). */
  includeDone?: boolean;
}

/** Todas las entradas de calendario entre `from` y `to` (ambos incluidos), ordenadas. */
export function getEntries(data: AppData, from: ISODate, to: ISODate, opts: EntryOptions = {}): CalEntry[] {
  const hidden = new Set(opts.hiddenTypes ?? []);
  const includeDone = opts.includeDone ?? true;
  const subjects = new Map(data.subjects.map((s) => [s.id, s]));
  const colorOf = (subjectId: ID | null, type: EntryType, own?: string | null) =>
    own || (subjectId && subjects.get(subjectId)?.color) || entryTypeInfo(type).color;
  const out: CalEntry[] = [];

  // Eventos (con sus repeticiones).
  for (const ev of data.events) {
    const type: EntryType = ev.type;
    if (hidden.has(type)) continue;
    for (const date of occurrencesBetween(ev.date, ev.recurrence, from, to, ev.exceptions)) {
      out.push({
        key: `event:${ev.id}:${date}`,
        source: 'event',
        refId: ev.id,
        type,
        title: ev.title || 'Sin título',
        date,
        start: ev.allDay ? null : ev.startTime,
        end: ev.allDay ? null : ev.endTime ?? (ev.startTime ? addMin(ev.startTime, 60) : null),
        allDay: ev.allDay || !ev.startTime,
        color: colorOf(ev.subjectId, type, ev.color),
        subjectId: ev.subjectId,
        done: false,
        movable: true,
        recurring: !!ev.recurrence,
        location: ev.location,
      });
    }
  }

  // Clases del horario de cada asignatura, dentro de las fechas de su curso.
  if (!hidden.has('class')) {
    const courses = new Map(data.courses.map((c) => [c.id, c]));
    const days = dateRange(from, to);
    for (const subject of data.subjects) {
      if (subject.archived || subject.schedule.length === 0) continue;
      const course = courses.get(subject.courseId);
      for (const date of days) {
        if (course && (date < course.startDate || date > course.endDate)) continue;
        const wd = isoWeekday(date);
        for (const slot of subject.schedule) {
          if (slot.weekday !== wd) continue;
          out.push({
            key: `class:${subject.id}:${slot.id}:${date}`,
            source: 'class',
            refId: subject.id,
            type: 'class',
            title: subject.name,
            date,
            start: slot.start,
            end: slot.end,
            allDay: false,
            color: subject.color,
            subjectId: subject.id,
            done: false,
            movable: false,
            recurring: true,
            location: slot.room,
          });
        }
      }
    }
  }

  // Exámenes.
  if (!hidden.has('exam')) {
    for (const exam of data.exams) {
      if (exam.date < from || exam.date > to) continue;
      out.push({
        key: `exam:${exam.id}`,
        source: 'exam',
        refId: exam.id,
        type: 'exam',
        title: exam.title || 'Examen',
        date: exam.date,
        start: exam.time,
        end: exam.time ? addMin(exam.time, exam.durationMin ?? 60) : null,
        allDay: !exam.time,
        color: colorOf(exam.subjectId, 'exam'),
        subjectId: exam.subjectId,
        done: false,
        movable: true,
        recurring: false,
        location: exam.location,
      });
    }
  }

  // Tareas, trabajos y entregas (por fecha límite).
  for (const task of data.tasks) {
    const type: EntryType = task.kind;
    if (hidden.has(type) || !task.dueDate) continue;
    const done = task.status === 'done';
    if (done && !includeDone) continue;
    const base = {
      source: 'task' as const,
      refId: task.id,
      type,
      title: task.title || 'Sin título',
      start: task.dueTime,
      end: task.dueTime ? addMin(task.dueTime, task.durationMin ?? 30) : null,
      allDay: !task.dueTime,
      color: colorOf(task.subjectId, type),
      subjectId: task.subjectId,
      location: '',
    };
    if (task.dueDate >= from && task.dueDate <= to) {
      out.push({ ...base, key: `task:${task.id}`, date: task.dueDate, done, movable: true, recurring: !!task.recurrence });
    }
    // Próximas repeticiones de una tarea recurrente (solo informativas).
    if (task.recurrence && !done) {
      for (const date of occurrencesBetween(task.dueDate, task.recurrence, from, to)) {
        if (date <= task.dueDate) continue;
        out.push({ ...base, key: `task:${task.id}:${date}`, date, done: false, movable: false, recurring: true });
      }
    }
  }

  // Sesiones de estudio.
  if (!hidden.has('study')) {
    for (const s of data.sessions) {
      if (s.date < from || s.date > to) continue;
      out.push({
        key: `session:${s.id}`,
        source: 'session',
        refId: s.id,
        type: 'study',
        title: s.title || 'Sesión de estudio',
        date: s.date,
        start: s.startTime,
        end: s.startTime ? addMin(s.startTime, s.durationMin) : null,
        allDay: !s.startTime,
        color: colorOf(s.subjectId, 'study'),
        subjectId: s.subjectId,
        done: s.status === 'done',
        movable: s.status !== 'done',
        recurring: false,
        location: '',
      });
    }
  }

  return out.sort(compareEntries);
}

export function compareEntries(a: CalEntry, b: CalEntry): number {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;
  if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
  const sa = a.start ?? '';
  const sb = b.start ?? '';
  if (sa !== sb) return sa < sb ? -1 : 1;
  return a.title.localeCompare(b.title, 'es');
}

export function groupByDate(entries: CalEntry[]): Map<ISODate, CalEntry[]> {
  const map = new Map<ISODate, CalEntry[]>();
  for (const e of entries) {
    const list = map.get(e.date);
    if (list) list.push(e);
    else map.set(e.date, [e]);
  }
  return map;
}

export interface BusyInterval {
  start: number;
  end: number;
}

/** Intervalos ocupados (en minutos del día) por clases, eventos y exámenes con hora. */
export function busyIntervals(data: AppData, date: ISODate): BusyInterval[] {
  const entries = getEntries(data, date, date, { hiddenTypes: ['task', 'assignment', 'delivery', 'study'] });
  const out: BusyInterval[] = [];
  for (const e of entries) {
    if (e.allDay || !e.start) continue;
    const start = timeToMin(e.start);
    const end = e.end ? timeToMin(e.end) : start + 60;
    if (end > start) out.push({ start, end });
  }
  return out.sort((a, b) => a.start - b.start);
}
