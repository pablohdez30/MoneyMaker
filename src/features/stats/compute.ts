/**
 * Cálculos de la pantalla de estadísticas. Son funciones puras sobre los datos
 * reales (tiempo registrado, sesiones, tareas y notas): aquí no se inventa ni
 * se estima nada.
 */
import {
  addDaysISO,
  addMonthsISO,
  capitalize,
  diffDays,
  fmtDate,
  monthEndISO,
  monthStartISO,
  toISO,
  weekStartISO,
} from '@/lib/dates';
import { gradeContext, roundGrade, summarizeCourse } from '@/lib/grades';
import { sessionTotals } from '@/lib/planner';
import { TOPIC_STATUSES } from '@/lib/labels';
import type { Course, GradeItem, ID, ISODate, StudyLog, StudySession, Subject, Task, TopicStatus } from '@/types';

/* ───────────── Periodo y agrupación ───────────── */

export type RangePreset = '7d' | '30d' | '90d' | 'course' | 'custom';
export type Granularity = 'day' | 'week' | 'month';

export const RANGE_PRESETS: { id: RangePreset; label: string }[] = [
  { id: '7d', label: '7 días' },
  { id: '30d', label: '30 días' },
  { id: '90d', label: '3 meses' },
  { id: 'course', label: 'Curso' },
  { id: 'custom', label: 'Personalizado' },
];

export const GRANULARITY_LABEL: Record<Granularity, { singular: string; plural: string; by: string }> = {
  day: { singular: 'día', plural: 'días', by: 'por día' },
  week: { singular: 'semana', plural: 'semanas', by: 'por semana' },
  month: { singular: 'mes', plural: 'meses', by: 'por mes' },
};

export interface DateRange {
  from: ISODate;
  to: ISODate;
}

/** Rango de fechas de cada opción. Los rangos predefinidos terminan hoy. */
export function resolveRange(
  preset: RangePreset,
  today: ISODate,
  course: Course | null,
  custom: { from: ISODate | null; to: ISODate | null },
): DateRange {
  switch (preset) {
    case '7d':
      return { from: addDaysISO(today, -6), to: today };
    case '30d':
      return { from: addDaysISO(today, -29), to: today };
    case '90d':
      return { from: addDaysISO(today, -89), to: today };
    case 'course': {
      if (!course) return { from: addDaysISO(today, -89), to: today };
      // Un curso que aún no ha empezado se muestra entero; uno en marcha, hasta hoy.
      if (course.startDate > today) return { from: course.startDate, to: course.endDate };
      return { from: course.startDate, to: course.endDate < today ? course.endDate : today };
    }
    case 'custom': {
      const from = custom.from ?? addDaysISO(today, -29);
      const to = custom.to ?? today;
      return from <= to ? { from, to } : { from: to, to: from };
    }
  }
}

export const rangeDays = (r: DateRange): number => diffDays(r.to, r.from) + 1;

const MAX_BARS = 62;

/** Agrupaciones que dan un número razonable de barras para el rango. */
export function allowedGranularities(r: DateRange): Granularity[] {
  const days = rangeDays(r);
  const out: Granularity[] = [];
  if (days <= MAX_BARS) out.push('day');
  if (days >= 14 && Math.ceil(days / 7) <= MAX_BARS) out.push('week');
  if (days >= 60) out.push('month');
  return out.length > 0 ? out : ['day'];
}

export function autoGranularity(r: DateRange): Granularity {
  const days = rangeDays(r);
  const allowed = allowedGranularities(r);
  const wanted: Granularity = days <= 31 ? 'day' : days <= 190 ? 'week' : 'month';
  return allowed.includes(wanted) ? wanted : allowed[allowed.length - 1];
}

export interface Bucket {
  key: string;
  from: ISODate;
  to: ISODate;
  /** Etiqueta corta para el eje. */
  label: string;
  /** Descripción completa para la tabla y los globos. */
  title: string;
}

/** Divide el rango en días, semanas (de lunes a domingo) o meses. */
export function makeBuckets(r: DateRange, g: Granularity): Bucket[] {
  const out: Bucket[] = [];
  const multiYear = r.from.slice(0, 4) !== r.to.slice(0, 4);
  if (g === 'day') {
    for (let d = r.from; d <= r.to; d = addDaysISO(d, 1)) {
      out.push({ key: d, from: d, to: d, label: fmtDate(d, 'd MMM'), title: capitalize(fmtDate(d, "EEEE d 'de' MMMM")) });
    }
    return out;
  }
  if (g === 'week') {
    for (let start = weekStartISO(r.from); start <= r.to; start = addDaysISO(start, 7)) {
      const from = start < r.from ? r.from : start;
      const end = addDaysISO(start, 6);
      const to = end > r.to ? r.to : end;
      const sameMonth = from.slice(0, 7) === to.slice(0, 7);
      out.push({
        key: start,
        from,
        to,
        label: fmtDate(from, 'd MMM'),
        title:
          from === to
            ? capitalize(fmtDate(from, "EEEE d 'de' MMMM"))
            : `Semana del ${fmtDate(from, sameMonth ? 'd' : 'd MMM')} al ${fmtDate(to, 'd MMM')}`,
      });
    }
    return out;
  }
  for (let start = monthStartISO(r.from); start <= r.to; start = addMonthsISO(start, 1)) {
    const from = start < r.from ? r.from : start;
    const end = monthEndISO(start);
    const to = end > r.to ? r.to : end;
    out.push({
      key: start,
      from,
      to,
      label: fmtDate(start, multiYear ? 'MMM yy' : 'MMM'),
      title: capitalize(fmtDate(start, 'MMMM yyyy')),
    });
  }
  return out;
}

function bucketIndex(buckets: Bucket[], date: ISODate): number {
  let lo = 0;
  let hi = buckets.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (date < buckets[mid].from) hi = mid - 1;
    else if (date > buckets[mid].to) lo = mid + 1;
    else return mid;
  }
  return -1;
}

export const inRange = (date: ISODate | null | undefined, r: DateRange): boolean => !!date && date >= r.from && date <= r.to;

/* ───────────── Tiempo de estudio ───────────── */

export function studyByBucket(logs: StudyLog[], buckets: Bucket[]): number[] {
  const out = buckets.map(() => 0);
  for (const l of logs) {
    const i = bucketIndex(buckets, l.date);
    if (i >= 0) out[i] += l.minutes;
  }
  return out;
}

/** Minutos por asignatura (clave null = sin asignatura), de más a menos. */
export function studyBySubject(logs: StudyLog[]): { subjectId: ID | null; minutes: number }[] {
  const map = new Map<ID | null, number>();
  for (const l of logs) map.set(l.subjectId, (map.get(l.subjectId) ?? 0) + l.minutes);
  return [...map.entries()]
    .map(([subjectId, minutes]) => ({ subjectId, minutes }))
    .filter((x) => x.minutes > 0)
    .sort((a, b) => b.minutes - a.minutes);
}

export interface StudySummary {
  total: number;
  /** Días del rango ya transcurridos (para la media diaria no cuentan los futuros). */
  elapsedDays: number;
  dailyAverage: number;
  activeDays: number;
  best: { date: ISODate; minutes: number } | null;
}

export function studySummary(logs: StudyLog[], r: DateRange, today: ISODate): StudySummary {
  const byDay = new Map<ISODate, number>();
  let total = 0;
  for (const l of logs) {
    if (!inRange(l.date, r) || l.minutes <= 0) continue;
    total += l.minutes;
    byDay.set(l.date, (byDay.get(l.date) ?? 0) + l.minutes);
  }
  let best: StudySummary['best'] = null;
  for (const [date, minutes] of byDay) {
    if (!best || minutes > best.minutes || (minutes === best.minutes && date > best.date)) best = { date, minutes };
  }
  const end = r.to < today ? r.to : today;
  const elapsedDays = end >= r.from ? diffDays(end, r.from) + 1 : 0;
  return { total, elapsedDays, dailyAverage: elapsedDays > 0 ? total / elapsedDays : 0, activeDays: byDay.size, best };
}

/** Racha actual (días seguidos estudiando hasta hoy o ayer) y mejor racha. */
export function studyStreak(logs: StudyLog[], today: ISODate): { current: number; best: number } {
  const days = new Set<ISODate>();
  for (const l of logs) if (l.minutes > 0) days.add(l.date);
  if (days.size === 0) return { current: 0, best: 0 };
  let current = 0;
  // Si hoy aún no se ha estudiado, la racha sigue viva hasta que acabe el día.
  let cursor = days.has(today) ? today : addDaysISO(today, -1);
  while (days.has(cursor)) {
    current += 1;
    cursor = addDaysISO(cursor, -1);
  }
  const sorted = [...days].sort();
  let best = 1;
  let run = 1;
  for (let i = 1; i < sorted.length; i++) {
    run = diffDays(sorted[i], sorted[i - 1]) === 1 ? run + 1 : 1;
    if (run > best) best = run;
  }
  return { current, best: Math.max(best, current) };
}

/* ───────────── Planificado frente a real ───────────── */

export interface PlanVsReal {
  planned: number[];
  real: number[];
  totalPlanned: number;
  totalReal: number;
  /** Minutos hechos dentro de las propias sesiones planificadas. */
  doneInSessions: number;
}

/**
 * Planificado = duración de las sesiones de estudio de cada tramo.
 * Real = tiempo de estudio registrado (temporizador, registro manual y
 * sesiones marcadas como hechas).
 */
export function planVsReal(sessions: StudySession[], logs: StudyLog[], buckets: Bucket[]): PlanVsReal {
  const planned = buckets.map((b) => sessionTotals(sessions, b.from, b.to).planned);
  const real = studyByBucket(logs, buckets);
  const whole = buckets.length > 0 ? sessionTotals(sessions, buckets[0].from, buckets[buckets.length - 1].to) : { planned: 0, done: 0 };
  return {
    planned,
    real,
    totalPlanned: planned.reduce((t, n) => t + n, 0),
    totalReal: real.reduce((t, n) => t + n, 0),
    doneInSessions: whole.done,
  };
}

/* ───────────── Tareas ───────────── */

const completedDay = (t: Task): ISODate | null => (t.status === 'done' && t.completedAt ? toISO(new Date(t.completedAt)) : null);

export interface TaskStats {
  total: number;
  done: number;
  pending: number;
  /** Pendientes cuya fecha límite ya ha pasado. */
  overdue: number;
  /** Completadas con fecha límite: a tiempo o con retraso. */
  onTime: number;
  late: number;
  rate: number;
}

/**
 * Tareas del periodo: las que vencen dentro de él y, si no tienen fecha
 * límite, las que se completaron o se crearon dentro de él.
 */
export function taskStats(tasks: Task[], r: DateRange, today: ISODate): TaskStats {
  let total = 0;
  let done = 0;
  let overdue = 0;
  let onTime = 0;
  let late = 0;
  for (const t of tasks) {
    const completed = completedDay(t);
    const ref = t.dueDate ?? completed ?? toISO(new Date(t.createdAt));
    if (!inRange(ref, r)) continue;
    total += 1;
    if (t.status === 'done') {
      done += 1;
      if (t.dueDate && completed) {
        if (completed <= t.dueDate) onTime += 1;
        else late += 1;
      }
    } else if (t.dueDate && t.dueDate < today) {
      overdue += 1;
    }
  }
  return { total, done, pending: total - done, overdue, onTime, late, rate: total > 0 ? done / total : 0 };
}

/** Nº de tareas completadas en cada tramo (según el día en que se completaron). */
export function completedByBucket(tasks: Task[], buckets: Bucket[]): number[] {
  const out = buckets.map(() => 0);
  for (const t of tasks) {
    const day = completedDay(t);
    if (!day) continue;
    const i = bucketIndex(buckets, day);
    if (i >= 0) out[i] += 1;
  }
  return out;
}

/* ───────────── Notas ───────────── */

export interface GradePoint {
  id: ID;
  subjectId: ID;
  date: ISODate;
  /** Nota en la escala del curso. */
  value: number;
  name: string;
  periodId: ID;
}

/** Notas ya calificadas y con fecha, en la escala del curso, por orden cronológico. */
export function gradePoints(
  course: Course,
  subjects: Subject[],
  grades: GradeItem[],
  opts: { periodId: ID | null; range: DateRange },
): GradePoint[] {
  const ids = new Set(subjects.map((s) => s.id));
  const out: GradePoint[] = [];
  for (const g of grades) {
    if (!ids.has(g.subjectId) || g.score === null || !g.date) continue;
    if (opts.periodId && g.periodId !== opts.periodId) continue;
    if (!inRange(g.date, opts.range)) continue;
    const max = g.maxScore > 0 ? g.maxScore : course.scaleMax;
    out.push({
      id: g.id,
      subjectId: g.subjectId,
      date: g.date,
      value: (g.score / max) * course.scaleMax,
      name: g.name || 'Nota',
      periodId: g.periodId,
    });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name, 'es'));
}

/** Media acumulada (sin ponderar) tras cada fecha con notas. */
export function runningAverage(points: GradePoint[]): { date: ISODate; value: number; count: number }[] {
  const out: { date: ISODate; value: number; count: number }[] = [];
  let sum = 0;
  let n = 0;
  for (const p of points) {
    sum += p.value;
    n += 1;
    const last = out[out.length - 1];
    if (last && last.date === p.date) {
      last.value = sum / n;
      last.count = n;
    } else {
      out.push({ date: p.date, value: sum / n, count: n });
    }
  }
  return out;
}

export interface SubjectGrades {
  subject: Subject;
  /** Nota provisional del curso (redondeada según el curso). */
  course: number | null;
  courseComplete: boolean;
  /** Nota provisional de cada evaluación, por id. */
  periods: Record<ID, { grade: number | null; complete: boolean }>;
}

export function subjectGrades(course: Course, subjects: Subject[], grades: GradeItem[]): SubjectGrades[] {
  return subjects.map((subject) => {
    const summary = summarizeCourse(gradeContext(course, subject, grades));
    const periods: SubjectGrades['periods'] = {};
    for (const p of summary.periods) {
      periods[p.periodId] = { grade: roundGrade(p.provisional, course), complete: p.complete };
    }
    return { subject, course: roundGrade(summary.provisional, course), courseComplete: summary.complete, periods };
  });
}

/* ───────────── Temario ───────────── */

/** Orden de lectura de la barra: de lo más avanzado a lo que falta. */
export const TOPIC_ORDER: TopicStatus[] = ['mastered', 'studied', 'needs_review', 'in_progress', 'not_started'];

export interface SyllabusRow {
  subject: Subject;
  total: number;
  counts: Record<TopicStatus, number>;
}

export function syllabusRows(subjects: Subject[]): SyllabusRow[] {
  return subjects
    .filter((s) => s.topics.length > 0)
    .map((subject) => {
      const counts = Object.fromEntries(TOPIC_STATUSES.map((s) => [s.id, 0])) as Record<TopicStatus, number>;
      for (const t of subject.topics) counts[t.status] = (counts[t.status] ?? 0) + 1;
      return { subject, total: subject.topics.length, counts };
    });
}
