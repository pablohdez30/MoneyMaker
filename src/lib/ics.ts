/**
 * Exportación del calendario a formato iCalendar (.ics), compatible con
 * Calendario de Apple, Google Calendar y Outlook.
 *
 * Las horas se escriben como «hora local flotante» (sin zona horaria): un
 * examen a las 10:00 aparece a las 10:00 en el dispositivo que lo importe.
 * Los recordatorios se exportan como alarmas (VALARM), así que el calendario
 * del sistema puede avisar aunque Aula esté cerrada.
 */
import { addDaysISO, isoWeekday, localDateTimeToMs, timeToMin, minToTime } from './dates';
import type { AppData, HHMM, ISODate, Recurrence, Reminder } from '@/types';

export interface IcsOptions {
  /** Solo elementos a partir de esta fecha (las series repetidas se exportan enteras). */
  from?: ISODate | null;
  events?: boolean;
  exams?: boolean;
  tasks?: boolean;
  sessions?: boolean;
  classes?: boolean;
}

const BYDAY = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];

function esc(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

/** Las líneas de más de 75 octetos se pliegan, como exige el estándar. */
function fold(line: string): string {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= 75) return line;
  const parts: string[] = [];
  let current = '';
  let bytes = 0;
  for (const ch of line) {
    const size = encoder.encode(ch).length;
    const limit = parts.length === 0 ? 75 : 74;
    if (bytes + size > limit) {
      parts.push(current);
      current = '';
      bytes = 0;
    }
    current += ch;
    bytes += size;
  }
  if (current) parts.push(current);
  return parts.join('\r\n ');
}

const compactDate = (d: ISODate) => d.replace(/-/g, '');
const compactTime = (t: HHMM) => `${t.replace(':', '')}00`;

function utcStamp(ms: number): string {
  return new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

function rrule(rule: Recurrence, start: ISODate, allDay: boolean): string {
  const parts = [`FREQ=${rule.freq.toUpperCase()}`];
  if (rule.interval > 1) parts.push(`INTERVAL=${Math.floor(rule.interval)}`);
  if (rule.freq === 'weekly') {
    const days = rule.weekdays.length ? rule.weekdays : [isoWeekday(start)];
    parts.push(`BYDAY=${days.map((d) => BYDAY[d - 1]).join(',')}`);
  }
  if (rule.until) parts.push(`UNTIL=${compactDate(rule.until)}${allDay ? '' : 'T235959'}`);
  return `RRULE:${parts.join(';')}`;
}

function alarms(reminders: Reminder[], summary: string): string[] {
  const out: string[] = [];
  for (const r of reminders) {
    out.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(summary)}`);
    if (r.at) out.push(`TRIGGER;VALUE=DATE-TIME:${utcStamp(localDateTimeToMs(r.at))}`);
    else out.push(`TRIGGER:-PT${Math.max(0, r.offsetMin ?? 0)}M`);
    out.push('END:VALARM');
  }
  return out;
}

interface VEvent {
  uid: string;
  summary: string;
  date: ISODate;
  start: HHMM | null;
  end: HHMM | null;
  description?: string;
  location?: string;
  category: string;
  recurrence?: Recurrence | null;
  exceptions?: ISODate[];
  reminders?: Reminder[];
  /** Hora de referencia de las alarmas de eventos de día completo. */
  allDayTime: HHMM;
}

function vevent(e: VEvent, stamp: string): string[] {
  const lines = ['BEGIN:VEVENT', `UID:${e.uid}@aula.app`, `DTSTAMP:${stamp}`];
  const allDay = !e.start;
  if (allDay) {
    lines.push(`DTSTART;VALUE=DATE:${compactDate(e.date)}`, `DTEND;VALUE=DATE:${compactDate(addDaysISO(e.date, 1))}`);
  } else {
    const start = e.start as HHMM;
    const end = e.end && timeToMin(e.end) > timeToMin(start) ? e.end : minToTime(Math.min(1439, timeToMin(start) + 60));
    lines.push(`DTSTART:${compactDate(e.date)}T${compactTime(start)}`, `DTEND:${compactDate(e.date)}T${compactTime(end)}`);
  }
  lines.push(`SUMMARY:${esc(e.summary)}`);
  if (e.description) lines.push(`DESCRIPTION:${esc(e.description)}`);
  if (e.location) lines.push(`LOCATION:${esc(e.location)}`);
  lines.push(`CATEGORIES:${esc(e.category)}`);
  if (e.recurrence) lines.push(rrule(e.recurrence, e.date, allDay));
  for (const ex of e.exceptions ?? []) {
    lines.push(allDay ? `EXDATE;VALUE=DATE:${compactDate(ex)}` : `EXDATE:${compactDate(ex)}T${compactTime(e.start as HHMM)}`);
  }
  if (e.reminders?.length) {
    // En eventos de día completo la alarma relativa se cuenta desde las 00:00:
    // la convertimos para que suene a la hora de referencia configurada.
    const adjusted = allDay
      ? e.reminders.map((r) => (r.at ? r : { ...r, offsetMin: (r.offsetMin ?? 0) - timeToMin(e.allDayTime) }))
      : e.reminders;
    for (const r of adjusted) {
      if (!r.at && (r.offsetMin ?? 0) < 0) {
        lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(e.summary)}`, `TRIGGER:PT${-(r.offsetMin ?? 0)}M`, 'END:VALARM');
      } else {
        lines.push(...alarms([r], e.summary));
      }
    }
  }
  lines.push('END:VEVENT');
  return lines;
}

export function buildICS(data: AppData, opts: IcsOptions = {}): string {
  const o = { events: true, exams: true, tasks: true, sessions: true, classes: true, ...opts };
  const from = o.from ?? null;
  const stamp = utcStamp(Date.now());
  const allDayTime = data.settings.notifications.allDayTime;
  const subjects = new Map(data.subjects.map((s) => [s.id, s]));
  const subjectName = (id: string | null) => (id ? (subjects.get(id)?.name ?? '') : '');
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Aula//Organizador academico//ES',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:Aula',
  ];
  const sessionOffsets: Reminder[] = data.settings.notifications.sessions.offsets.map((offsetMin, i) => ({
    id: `s${i}`,
    offsetMin,
    at: null,
  }));

  if (o.events) {
    for (const ev of data.events) {
      if (from && !ev.recurrence && ev.date < from) continue;
      if (from && ev.recurrence?.until && ev.recurrence.until < from) continue;
      lines.push(
        ...vevent(
          {
            uid: `event-${ev.id}`,
            summary: ev.title || 'Evento',
            date: ev.date,
            start: ev.allDay ? null : ev.startTime,
            end: ev.allDay ? null : ev.endTime,
            description: [subjectName(ev.subjectId), ev.notes].filter(Boolean).join('\n'),
            location: ev.location,
            category: ev.type === 'class' ? 'Clase' : ev.type === 'personal' ? 'Personal' : 'Evento',
            recurrence: ev.recurrence,
            exceptions: ev.exceptions,
            reminders: ev.reminders,
            allDayTime,
          },
          stamp,
        ),
      );
    }
  }

  if (o.exams) {
    for (const exam of data.exams) {
      if (from && exam.date < from) continue;
      const subject = subjectName(exam.subjectId);
      lines.push(
        ...vevent(
          {
            uid: `exam-${exam.id}`,
            summary: `Examen: ${exam.title || subject || 'sin título'}`,
            date: exam.date,
            start: exam.time,
            end: exam.time ? minToTime(Math.min(1439, timeToMin(exam.time) + (exam.durationMin ?? 60))) : null,
            description: [subject, exam.notes].filter(Boolean).join('\n'),
            location: exam.location,
            category: 'Examen',
            reminders: exam.reminders,
            allDayTime,
          },
          stamp,
        ),
      );
    }
  }

  if (o.tasks) {
    for (const task of data.tasks) {
      if (task.status === 'done' || !task.dueDate) continue;
      if (from && task.dueDate < from && !task.recurrence) continue;
      const label = task.kind === 'delivery' ? 'Entrega' : task.kind === 'assignment' ? 'Trabajo' : 'Tarea';
      lines.push(
        ...vevent(
          {
            uid: `task-${task.id}`,
            summary: `${label}: ${task.title || 'sin título'}`,
            date: task.dueDate,
            start: task.dueTime,
            end: task.dueTime ? minToTime(Math.min(1439, timeToMin(task.dueTime) + (task.durationMin ?? 30))) : null,
            description: [subjectName(task.subjectId), task.description].filter(Boolean).join('\n'),
            category: label,
            recurrence: task.recurrence,
            reminders: task.reminders,
            allDayTime,
          },
          stamp,
        ),
      );
    }
  }

  if (o.sessions) {
    for (const s of data.sessions) {
      if (s.status === 'done' || (from && s.date < from)) continue;
      lines.push(
        ...vevent(
          {
            uid: `session-${s.id}`,
            summary: s.title || 'Sesión de estudio',
            date: s.date,
            start: s.startTime,
            end: s.startTime ? minToTime(Math.min(1439, timeToMin(s.startTime) + s.durationMin)) : null,
            description: subjectName(s.subjectId),
            category: 'Estudio',
            reminders: s.startTime ? sessionOffsets : [],
            allDayTime,
          },
          stamp,
        ),
      );
    }
  }

  if (o.classes) {
    const courses = new Map(data.courses.map((c) => [c.id, c]));
    for (const subject of data.subjects) {
      if (subject.archived) continue;
      const course = courses.get(subject.courseId);
      if (!course || (from && course.endDate < from)) continue;
      for (const slot of subject.schedule) {
        // Primera fecha del curso que cae en ese día de la semana.
        let first = course.startDate;
        for (let i = 0; i < 7 && isoWeekday(first) !== slot.weekday; i++) first = addDaysISO(first, 1);
        if (first > course.endDate) continue;
        lines.push(
          ...vevent(
            {
              uid: `class-${subject.id}-${slot.id}`,
              summary: subject.name || 'Clase',
              date: first,
              start: slot.start,
              end: slot.end,
              description: subject.teacher,
              location: slot.room,
              category: 'Clase',
              recurrence: { freq: 'weekly', interval: 1, weekdays: [slot.weekday], until: course.endDate },
              allDayTime,
            },
            stamp,
          ),
        );
      }
    }
  }

  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}
