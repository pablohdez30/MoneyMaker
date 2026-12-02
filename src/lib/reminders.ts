/**
 * Cálculo de recordatorios: a partir de los datos devuelve qué avisos tocan en
 * una ventana de tiempo. Es una función pura; quién los entrega (notificación
 * del sistema, bandeja de avisos o servidor push) se decide en otra capa.
 */
import {
  addDaysISO,
  capitalize,
  dateTimeToMs,
  diffDays,
  fmtDuration,
  fmtShort,
  localDateTimeToMs,
  toISO,
} from './dates';
import { occurrencesBetween } from './recurrence';
import type { AppData, HHMM, ISODate, Reminder } from '@/types';

export type ReminderKind = 'exam' | 'task' | 'event' | 'session' | 'overdue' | 'daily';

export interface DueReminder {
  /** Identificador estable: evita entregar dos veces el mismo aviso. */
  key: string;
  /** Momento en que debe sonar (ms). */
  at: number;
  kind: ReminderKind;
  title: string;
  body: string;
  /** Pantalla que se abre al tocarlo. */
  url: string;
}

const DAY = 86_400_000;

/** «Hoy a las 10:00», «Mañana», «En 3 días (lun, 7 dic)». */
function whenText(date: ISODate, time: HHMM | null, atMs: number): string {
  const n = diffDays(date, toISO(new Date(atMs)));
  const hour = time ? ` a las ${time}` : '';
  if (n <= 0) return `Hoy${hour}`;
  if (n === 1) return `Mañana${hour}`;
  return `En ${n} días (${fmtShort(date)})${hour}`;
}

function reminderTime(r: Reminder, date: ISODate, time: HHMM | null, allDayTime: HHMM): number {
  if (r.at) return localDateTimeToMs(r.at);
  return dateTimeToMs(date, time, allDayTime) - (r.offsetMin ?? 0) * 60_000;
}

/** Avisos cuyo momento cae en [fromMs, toMs]. */
export function buildReminders(data: AppData, fromMs: number, toMs: number): DueReminder[] {
  const n = data.settings.notifications;
  const out: DueReminder[] = [];
  const subjects = new Map(data.subjects.map((s) => [s.id, s]));
  const inWindow = (at: number) => at >= fromMs && at <= toMs;
  const subjectName = (id: string | null) => (id ? subjects.get(id)?.name : undefined);

  if (n.exams.enabled) {
    for (const exam of data.exams) {
      for (const r of exam.reminders) {
        const at = reminderTime(r, exam.date, exam.time, n.allDayTime);
        if (!inWindow(at)) continue;
        out.push({
          key: `exam:${exam.id}:${r.id}:${r.at ?? `${exam.date}T${exam.time ?? ''}`}`,
          at,
          kind: 'exam',
          title: `Examen: ${exam.title || subjectName(exam.subjectId) || 'sin título'}`,
          body: [whenText(exam.date, exam.time, at), subjectName(exam.subjectId), exam.location].filter(Boolean).join(' · '),
          url: '#/calendario',
        });
      }
    }
  }

  if (n.tasks.enabled) {
    for (const task of data.tasks) {
      if (task.status === 'done' || !task.dueDate) continue;
      const label = task.kind === 'delivery' ? 'Entrega' : task.kind === 'assignment' ? 'Trabajo' : 'Tarea';
      for (const r of task.reminders) {
        const at = reminderTime(r, task.dueDate, task.dueTime, n.allDayTime);
        if (!inWindow(at)) continue;
        out.push({
          key: `task:${task.id}:${r.id}:${r.at ?? `${task.dueDate}T${task.dueTime ?? ''}`}`,
          at,
          kind: 'task',
          title: `${label}: ${task.title || 'sin título'}`,
          body: [`Vence ${whenText(task.dueDate, task.dueTime, at).toLowerCase()}`, subjectName(task.subjectId)]
            .filter(Boolean)
            .join(' · '),
          url: '#/tareas',
        });
      }
    }
  }

  if (n.events.enabled) {
    const fromDate = toISO(new Date(fromMs - DAY));
    for (const ev of data.events) {
      if (ev.reminders.length === 0) continue;
      const maxOffset = Math.max(0, ...ev.reminders.map((r) => r.offsetMin ?? 0));
      const toDate = toISO(new Date(toMs + maxOffset * 60_000 + DAY));
      const dates = occurrencesBetween(ev.date, ev.recurrence, fromDate, toDate, ev.exceptions);
      for (const r of ev.reminders) {
        if (r.at) {
          const at = localDateTimeToMs(r.at);
          if (inWindow(at)) {
            out.push({
              key: `event:${ev.id}:${r.id}:${r.at}`,
              at,
              kind: 'event',
              title: ev.title || 'Evento',
              body: [whenText(ev.date, ev.allDay ? null : ev.startTime, at), ev.location].filter(Boolean).join(' · '),
              url: '#/calendario',
            });
          }
          continue;
        }
        for (const date of dates) {
          const time = ev.allDay ? null : ev.startTime;
          const at = reminderTime(r, date, time, n.allDayTime);
          if (!inWindow(at)) continue;
          out.push({
            key: `event:${ev.id}:${r.id}:${date}T${time ?? ''}`,
            at,
            kind: 'event',
            title: ev.title || 'Evento',
            body: [whenText(date, time, at), ev.location].filter(Boolean).join(' · '),
            url: '#/calendario',
          });
        }
      }
    }
  }

  if (n.sessions.enabled) {
    for (const s of data.sessions) {
      if (s.status !== 'planned' || !s.startTime) continue;
      const start = dateTimeToMs(s.date, s.startTime);
      for (const offset of n.sessions.offsets) {
        const at = start - offset * 60_000;
        if (!inWindow(at)) continue;
        const review = s.kind === 'review' || s.kind === 'final_review';
        out.push({
          key: `session:${s.id}:${offset}:${s.date}T${s.startTime}`,
          at,
          kind: 'session',
          title: review ? `Repaso programado: ${s.title}` : `Sesión de estudio: ${s.title}`,
          body: [
            offset === 0 ? `Empieza ahora (${s.startTime})` : `Empieza a las ${s.startTime}`,
            fmtDuration(s.durationMin),
            subjectName(s.subjectId),
          ]
            .filter(Boolean)
            .join(' · '),
          url: '#/planificador',
        });
      }
    }
  }

  // Resúmenes diarios: se calculan para cada día de la ventana.
  const firstDay = toISO(new Date(fromMs));
  const lastDay = toISO(new Date(toMs));
  for (let day = firstDay; day <= lastDay; day = addDaysISO(day, 1)) {
    if (n.overdue.enabled) {
      const at = dateTimeToMs(day, n.overdue.time);
      if (inWindow(at)) {
        const overdue = data.tasks.filter((t) => t.status !== 'done' && t.dueDate && t.dueDate < day);
        if (overdue.length > 0) {
          out.push({
            key: `overdue:${day}`,
            at,
            kind: 'overdue',
            title: overdue.length === 1 ? 'Tienes 1 tarea atrasada' : `Tienes ${overdue.length} tareas atrasadas`,
            body: overdue
              .slice(0, 3)
              .map((t) => t.title)
              .join(' · '),
            url: '#/tareas',
          });
        }
      }
    }
    if (n.dailyPlan.enabled) {
      const at = dateTimeToMs(day, n.dailyPlan.time);
      if (inWindow(at)) {
        const tasks = data.tasks.filter((t) => t.status !== 'done' && t.dueDate === day).length;
        const sessions = data.sessions.filter((s) => s.date === day && s.status === 'planned');
        const minutes = sessions.reduce((t, s) => t + s.durationMin, 0);
        const exams = data.exams.filter((e) => e.date === day);
        const parts: string[] = [];
        if (exams.length) parts.push(exams.length === 1 ? `Examen: ${exams[0].title}` : `${exams.length} exámenes`);
        if (tasks) parts.push(tasks === 1 ? '1 tarea para hoy' : `${tasks} tareas para hoy`);
        if (sessions.length) parts.push(`${fmtDuration(minutes)} de estudio en ${sessions.length === 1 ? '1 sesión' : `${sessions.length} sesiones`}`);
        if (parts.length > 0) {
          out.push({
            key: `daily:${day}`,
            at,
            kind: 'daily',
            title: `Tu plan para hoy, ${capitalize(fmtShort(day))}`,
            body: parts.join(' · '),
            url: '#/',
          });
        }
      }
    }
  }

  return out.sort((a, b) => a.at - b.at);
}
