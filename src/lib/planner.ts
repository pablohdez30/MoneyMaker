/**
 * Planificador de estudio (algoritmo propio, sin servicios externos).
 *
 * Idea general:
 *  1. Cada examen se convierte en una lista ordenada de trabajo: estudiar cada
 *     tema, repasarlo después, hacer ejercicios y un repaso general (y,
 *     opcionalmente, un simulacro) justo antes del examen.
 *  2. Cada día tiene una capacidad: los minutos disponibles (por día de la
 *     semana o fecha concreta), limitados por el máximo diario y por los huecos
 *     libres que dejan clases, eventos y sesiones ya fijadas.
 *  3. Los exámenes se atienden por orden de fecha (el más cercano primero, que
 *     es lo óptimo para llegar a todos) y el trabajo de cada uno se reparte de
 *     forma uniforme entre sus días disponibles, en proporción a la capacidad
 *     de cada día. Así no se acumula todo al final ni se sobrecarga ningún día.
 *  4. Si no cabe, primero se recortan repasos y ejercicios; si aun así no cabe,
 *     se avisa de que el plan no es realista y de cuánto tiempo falta.
 *
 * Reorganizar = volver a ejecutar el algoritmo: lo ya estudiado (sesiones
 * hechas o a medias) se descuenta y las sesiones fijadas a mano se respetan.
 */
import { busyIntervals } from './calendar';
import { addDaysISO, dateRange, diffDays, fmtDuration, isoWeekday, minToTime, timeToMin } from './dates';
import { newSession } from '@/state/defaults';
import type {
  AppData,
  Exam,
  HHMM,
  ID,
  ISODate,
  PlannerSettings,
  SessionKind,
  StudySession,
  Subject,
  Task,
} from '@/types';

const MIN_CHUNK = 15;
/** Por encima de este uso del tiempo disponible el plan se considera «muy ajustado». */
const TIGHT_RATIO = 0.85;
const MAX_HORIZON_DAYS = 400;

const floor5 = (n: number) => Math.floor((n + 1e-6) / 5) * 5;
const round5 = (n: number) => Math.max(0, Math.round(n / 5) * 5);
const ceil5 = (n: number) => Math.ceil((n - 1e-6) / 5) * 5;

export interface PlanInput {
  data: AppData;
  today: ISODate;
  /** Hora actual: hoy solo se planifica a partir de ahora. */
  now?: HHMM;
}

export interface GoalReport {
  goalId: ID;
  kind: 'exam' | 'task';
  title: string;
  subjectId: ID | null;
  deadline: ISODate;
  daysLeft: number;
  /** Trabajo total que queda por hacer (antes de recortes). */
  requiredMin: number;
  scheduledMin: number;
  unscheduledMin: number;
  /** Tiempo libre disponible hasta la fecha límite cuando se planificó este objetivo. */
  capacityMin: number;
  /** Minutos de repaso/ejercicios que se han tenido que recortar. */
  trimmedMin: number;
  status: 'ok' | 'tight' | 'impossible' | 'done' | 'no_time';
  message: string;
  suggestion: string | null;
}

export interface DayLoad {
  date: ISODate;
  /** Minutos de estudio disponibles ese día. */
  capacity: number;
  /** Minutos planificados (nuevos + sesiones que se conservan). */
  planned: number;
  rest: boolean;
}

export interface PlanResult {
  /** Sesiones nuevas (automáticas) que sustituyen al plan anterior. */
  sessions: StudySession[];
  reports: GoalReport[];
  days: DayLoad[];
  warnings: string[];
  totalMin: number;
}

interface Interval {
  start: number;
  end: number;
}

interface WorkItem {
  kind: SessionKind;
  topicId: ID | null;
  title: string;
  minutes: number;
  /** Lo esencial (estudiar) no se recorta; repasos y ejercicios sí. */
  essential: boolean;
  /** Va pegado al final, justo antes de la fecha límite. */
  pinned: boolean;
}

interface Goal {
  id: ID;
  kind: 'exam' | 'task';
  title: string;
  subjectId: ID | null;
  examId: ID | null;
  taskId: ID | null;
  /** Primer y último día en que se puede trabajar en él (incluidos). */
  from: ISODate;
  lastDay: ISODate;
  deadline: ISODate;
  difficulty: number;
  items: WorkItem[];
  note: string | null;
}

interface Placement {
  goalIndex: number;
  seq: number;
  goal: Goal;
  item: WorkItem;
  minutes: number;
  start: number | null;
}

/* ───────────────────────────── Capacidad diaria ───────────────────────────── */

/** Minutos de estudio configurados para una fecha (0 = día de descanso). */
export function availabilityFor(planner: PlannerSettings, date: ISODate): number {
  if (planner.restDates.includes(date)) return 0;
  const override = planner.overrides[date];
  const base = override !== undefined ? override : planner.weekly[isoWeekday(date)]?.minutes ?? 0;
  return Math.max(0, Math.min(base, planner.maxDailyMin));
}

function subtract(free: Interval[], busy: Interval): Interval[] {
  const out: Interval[] = [];
  for (const iv of free) {
    if (busy.end <= iv.start || busy.start >= iv.end) {
      out.push(iv);
      continue;
    }
    if (busy.start > iv.start) out.push({ start: iv.start, end: busy.start });
    if (busy.end < iv.end) out.push({ start: busy.end, end: iv.end });
  }
  return out;
}

class DayPlan {
  cap: number;
  readonly initial: number;
  free: Interval[];
  readonly timed: boolean;
  placements: Placement[] = [];
  kept = 0;

  constructor(
    readonly date: ISODate,
    cap: number,
    free: Interval[] | null,
    private readonly breakMin: number,
    private readonly sessionMin: number,
  ) {
    this.timed = free !== null;
    this.free = (free ?? []).map((iv) => ({ start: ceil5(iv.start), end: floor5(iv.end) })).filter((iv) => iv.end - iv.start >= 5);
    this.cap = cap;
    this.initial = Math.min(cap, this.fitCapacity());
  }

  clone(): DayPlan {
    const c = new DayPlan(this.date, this.cap, this.timed ? this.free.map((iv) => ({ ...iv })) : null, this.breakMin, this.sessionMin);
    return c;
  }

  /** Minutos netos que caben en los huecos libres, descontando descansos. */
  private fitCapacity(): number {
    if (!this.timed) return this.cap;
    let total = 0;
    const cycle = this.sessionMin + this.breakMin;
    for (const iv of this.free) {
      const len = iv.end - iv.start;
      if (len < MIN_CHUNK) continue;
      const full = Math.floor(len / cycle);
      const rest = len - full * cycle;
      total += full * this.sessionMin + Math.min(rest, this.sessionMin);
    }
    return total;
  }

  available(): number {
    return Math.max(0, Math.min(this.cap, this.fitCapacity()));
  }

  /** Mayor bloque que cabe ahora mismo (hasta `desired`), en múltiplos de 5. */
  fit(desired: number): number {
    let limit = Math.min(desired, this.cap);
    if (this.timed) {
      let longest = 0;
      for (const iv of this.free) longest = Math.max(longest, iv.end - iv.start);
      limit = Math.min(limit, longest);
    }
    const m = floor5(limit);
    return m >= Math.min(MIN_CHUNK, desired) ? m : 0;
  }

  /** Reserva `minutes` en el primer hueco libre. Devuelve la hora de inicio (null = sin hora). */
  place(minutes: number): { start: number | null } | null {
    if (minutes <= 0 || minutes > this.cap + 1e-6) return null;
    if (!this.timed) {
      this.cap -= minutes;
      return { start: null };
    }
    for (let i = 0; i < this.free.length; i++) {
      const iv = this.free[i];
      if (iv.end - iv.start < minutes) continue;
      const start = iv.start;
      const consumed = start + minutes + this.breakMin;
      if (consumed >= iv.end - 4) this.free.splice(i, 1);
      else iv.start = ceil5(consumed);
      this.cap -= minutes;
      return { start };
    }
    return null;
  }

  /** Bloquea un intervalo ocupado por una sesión que se conserva. */
  block(start: number, minutes: number): void {
    if (this.timed) this.free = subtract(this.free, { start, end: start + minutes + this.breakMin });
  }
}

/* ───────────────────────────── Trabajo por examen ───────────────────────────── */

function splitChunks(minutes: number, sessionMin: number): number[] {
  const total = round5(minutes);
  if (total < 5) return [];
  const n = Math.max(1, Math.ceil(total / Math.max(MIN_CHUNK, sessionMin)));
  const base = floor5(total / n);
  const chunks = Array.from({ length: n }, () => base);
  let rest = total - base * n;
  for (let i = 0; rest > 0; i = (i + 1) % n, rest -= 5) chunks[i] += 5;
  return chunks.filter((c) => c > 0);
}

function targetMultiplier(target: number | null, scaleMax: number): number {
  if (target === null || scaleMax <= 0) return 1;
  const r = target / scaleMax;
  if (r >= 0.9) return 1.3;
  if (r >= 0.8) return 1.15;
  if (r <= 0.55) return 0.8;
  return 1;
}

function difficultyMultiplier(difficulty: number): number {
  return 1 + (Math.max(1, Math.min(5, difficulty)) - 3) * 0.1;
}

/** Sesiones cuyo trabajo ya cuenta: hechas, a medias o fijadas a mano para el futuro. */
function keptSessions(sessions: StudySession[], today: ISODate): { session: StudySession; minutes: number; future: boolean }[] {
  const out: { session: StudySession; minutes: number; future: boolean }[] = [];
  for (const s of sessions) {
    if (s.status === 'done') out.push({ session: s, minutes: s.doneMin || s.durationMin, future: false });
    else if (s.doneMin > 0) out.push({ session: s, minutes: s.doneMin, future: false });
    else if (s.status === 'planned' && (s.locked || !s.auto) && s.date >= today) {
      out.push({ session: s, minutes: s.durationMin, future: true });
    }
  }
  return out;
}

function examGoal(exam: Exam, subject: Subject | undefined, data: AppData, today: ISODate, kept: ReturnType<typeof keptSessions>): Goal {
  const planner = data.settings.planner;
  const course = data.courses.find((c) => c.id === subject?.courseId);
  const scaleMax = course?.scaleMax ?? 10;
  const mult = targetMultiplier(exam.targetGrade ?? subject?.targetGrade ?? null, scaleMax) * difficultyMultiplier(subject?.difficulty ?? 3);
  const defaultMin = subject?.defaultTopicMin ?? 90;
  const allTopics = subject?.topics ?? [];
  const selected = exam.topicIds.length > 0 ? allTopics.filter((t) => exam.topicIds.includes(t.id)) : allTopics;

  const doneFor = (kind: SessionKind, topicId: ID | null, sameExam: boolean) =>
    kept
      .filter(
        (k) =>
          k.session.kind === kind &&
          (topicId === null ? true : k.session.topicId === topicId) &&
          (!sameExam || k.session.examId === exam.id),
      )
      .reduce((t, k) => t + k.minutes, 0);

  const study: WorkItem[] = [];
  const reviews: WorkItem[] = [];
  let studyBase = 0;
  let note: string | null = null;

  if (selected.length === 0) {
    // Sin temario: un bloque genérico para no dejar el examen sin preparar.
    note = 'Este examen no tiene temas. Añade el temario a la asignatura para repartir el estudio tema a tema.';
    const need = round5(defaultMin * planner.paceFactor - doneFor('study', null, true));
    studyBase = defaultMin * planner.paceFactor;
    if (need >= 10) {
      study.push({ kind: 'study', topicId: null, title: `Estudiar · ${exam.title || subject?.name || 'Examen'}`, minutes: need, essential: true, pinned: false });
    }
  }

  for (const topic of selected) {
    const est = (topic.estMin ?? defaultMin) * planner.paceFactor;
    if (topic.status !== 'mastered') studyBase += est;
    const done = doneFor('study', topic.id, false);
    let need = 0;
    if (topic.status === 'not_started') need = est - done;
    else if (topic.status === 'in_progress') need = done > 0 ? est - done : est * 0.5;
    need = round5(need);
    if (need >= 10) {
      study.push({ kind: 'study', topicId: topic.id, title: `Estudiar: ${topic.name}`, minutes: need, essential: true, pinned: false });
    }
    if (topic.status !== 'mastered') {
      const factor = topic.status === 'needs_review' ? 1.5 : 1;
      const rev = round5(est * planner.reviewRatio * mult * factor - doneFor('review', topic.id, true));
      if (rev >= 10) {
        reviews.push({ kind: 'review', topicId: topic.id, title: `Repasar: ${topic.name}`, minutes: rev, essential: false, pinned: false });
      }
    }
  }

  const practiceTotal = round5(studyBase * planner.practiceRatio * mult - doneFor('practice', null, true));
  const practiceChunks = practiceTotal >= 10 ? splitChunks(practiceTotal, planner.sessionMin) : [];
  const practiceItem = (minutes: number): WorkItem => ({
    kind: 'practice',
    topicId: null,
    title: `Ejercicios · ${subject?.name ?? exam.title}`,
    minutes,
    essential: false,
    pinned: false,
  });

  // Orden de trabajo: estudiar un tema, repasar el anterior, ejercicios cada dos temas.
  const items: WorkItem[] = [];
  const reviewByTopic = new Map(reviews.map((r) => [r.topicId, r]));
  const usedReviews = new Set<WorkItem>();
  let practiceIdx = 0;
  const studiedTopics = selected.filter((t) => study.some((s) => s.topicId === t.id));
  study.forEach((s, i) => {
    items.push(s);
    if (i >= 1) {
      const prevTopic = studiedTopics[i - 1];
      const r = prevTopic ? reviewByTopic.get(prevTopic.id) : undefined;
      if (r && !usedReviews.has(r)) {
        items.push(r);
        usedReviews.add(r);
      }
    }
    if (i % 2 === 1 && practiceIdx < practiceChunks.length - 1) items.push(practiceItem(practiceChunks[practiceIdx++]));
  });
  for (const r of reviews) if (!usedReviews.has(r)) items.push(r);
  while (practiceIdx < practiceChunks.length) items.push(practiceItem(practiceChunks[practiceIdx++]));

  if (planner.mockExam) {
    const mock = round5(planner.mockMin - doneFor('mock', null, true));
    if (mock >= 10) items.push({ kind: 'mock', topicId: null, title: `Simulacro · ${exam.title || subject?.name || 'Examen'}`, minutes: mock, essential: false, pinned: true });
  }
  const finalReview = round5(planner.finalReviewMin - doneFor('final_review', null, true));
  if (finalReview >= 10) {
    items.push({ kind: 'final_review', topicId: null, title: `Repaso general · ${exam.title || subject?.name || 'Examen'}`, minutes: finalReview, essential: false, pinned: true });
  }

  return {
    id: exam.id,
    kind: 'exam',
    title: exam.title || subject?.name || 'Examen',
    subjectId: exam.subjectId,
    examId: exam.id,
    taskId: null,
    from: today,
    lastDay: addDaysISO(exam.date, -1),
    deadline: exam.date,
    difficulty: subject?.difficulty ?? 3,
    items,
    note,
  };
}

function taskGoal(task: Task, subject: Subject | undefined, today: ISODate, kept: ReturnType<typeof keptSessions>): Goal | null {
  if (!task.dueDate || !task.durationMin || task.status === 'done') return null;
  const progress = task.subtasks.length > 0 ? task.subtasks.filter((s) => s.done).length / task.subtasks.length : 0;
  const done = kept.filter((k) => k.session.taskId === task.id).reduce((t, k) => t + k.minutes, 0);
  const need = round5(task.durationMin * (1 - progress) - done);
  const from = task.startDate && task.startDate > today ? task.startDate : today;
  return {
    id: task.id,
    kind: 'task',
    title: task.title || 'Tarea',
    subjectId: task.subjectId,
    examId: null,
    taskId: task.id,
    from,
    lastDay: task.dueDate,
    deadline: task.dueDate,
    difficulty: subject?.difficulty ?? 3,
    items: need >= 10 ? [{ kind: 'task', topicId: null, title: task.title || 'Tarea', minutes: need, essential: true, pinned: false }] : [],
    note: null,
  };
}

/* ───────────────────────────── Algoritmo ───────────────────────────── */

export function generatePlan(input: PlanInput): PlanResult {
  const { data, today } = input;
  const planner = data.settings.planner;
  const subjects = new Map(data.subjects.map((s) => [s.id, s]));
  const kept = keptSessions(data.sessions, today);
  const warnings: string[] = [];

  // 1) Objetivos, del más urgente al más lejano.
  const goals: Goal[] = [];
  for (const exam of data.exams) {
    if (!exam.planEnabled || exam.date <= today) continue;
    if (diffDays(exam.date, today) > MAX_HORIZON_DAYS) continue;
    goals.push(examGoal(exam, exam.subjectId ? subjects.get(exam.subjectId) : undefined, data, today, kept));
  }
  if (planner.includeTasks) {
    for (const task of data.tasks) {
      if (!task.dueDate || task.dueDate < today || diffDays(task.dueDate, today) > MAX_HORIZON_DAYS) continue;
      const g = taskGoal(task, task.subjectId ? subjects.get(task.subjectId) : undefined, today, kept);
      if (g) goals.push(g);
    }
  }
  goals.sort(
    (a, b) =>
      a.deadline.localeCompare(b.deadline) ||
      (planner.prioritizeHard ? b.difficulty - a.difficulty : 0) ||
      a.title.localeCompare(b.title, 'es'),
  );

  // 2) Capacidad de cada día.
  const horizonEnd = goals.reduce((max, g) => (g.lastDay > max ? g.lastDay : max), today);
  const dayList = dateRange(today, horizonEnd);
  const days = new Map<ISODate, DayPlan>();
  const pristine = new Map<ISODate, DayPlan>();
  const nowMin = input.now ? ceil5(timeToMin(input.now) + 5) : 0;
  const keptByDate = new Map<ISODate, typeof kept>();
  for (const k of kept) {
    const list = keptByDate.get(k.session.date) ?? [];
    list.push(k);
    keptByDate.set(k.session.date, list);
  }

  for (const date of dayList) {
    const avail = availabilityFor(planner, date);
    const window = planner.weekly[isoWeekday(date)];
    const wStart = window ? timeToMin(window.start) : 0;
    const wEnd = window ? timeToMin(window.end) : 0;
    let free: Interval[] | null = null;
    if (wEnd - wStart >= MIN_CHUNK) {
      free = [{ start: date === today ? Math.max(wStart, nowMin) : wStart, end: wEnd }];
      if (free[0].end <= free[0].start) free = [];
      for (const busy of busyIntervals(data, date)) free = subtract(free, busy);
    }
    const dayKept = keptByDate.get(date) ?? [];
    const keptMin = dayKept.reduce((t, k) => t + k.minutes, 0);
    const day = new DayPlan(date, Math.max(0, avail - keptMin), free, planner.breakMin, planner.sessionMin);
    day.kept = keptMin;
    for (const k of dayKept) {
      if (k.session.startTime) day.block(timeToMin(k.session.startTime), k.minutes);
    }
    days.set(date, day);
    pristine.set(date, day.clone());
  }

  // 3) Reparto.
  const reports: GoalReport[] = [];
  goals.forEach((goal, goalIndex) => {
    const eligible = dayList.filter((d) => d >= goal.from && d <= goal.lastDay).map((d) => days.get(d)!);
    const required = goal.items.reduce((t, i) => t + i.minutes, 0);
    const capacity = eligible.reduce((t, d) => t + d.available(), 0);
    const daysLeft = diffDays(goal.deadline, today);
    const baseReport = {
      goalId: goal.id,
      kind: goal.kind,
      title: goal.title,
      subjectId: goal.subjectId,
      deadline: goal.deadline,
      daysLeft,
      requiredMin: required,
      capacityMin: capacity,
    };

    if (required === 0) {
      reports.push({
        ...baseReport,
        scheduledMin: 0,
        unscheduledMin: 0,
        trimmedMin: 0,
        status: 'done',
        message: goal.note ?? 'Todo el trabajo previsto está hecho o ya tiene sesiones fijadas.',
        suggestion: null,
      });
      return;
    }

    // Si no cabe, recortamos primero lo no esencial (repasos, ejercicios, simulacro).
    let trimmed = 0;
    let items = goal.items.map((i) => ({ ...i }));
    if (required > capacity) {
      const essential = items.filter((i) => i.essential).reduce((t, i) => t + i.minutes, 0);
      const optional = required - essential;
      const room = Math.max(0, capacity - essential);
      const ratio = optional > 0 ? room / optional : 0;
      for (const item of items) {
        if (item.essential) continue;
        const next = floor5(item.minutes * ratio);
        trimmed += item.minutes - (next >= 10 ? next : 0);
        item.minutes = next >= 10 ? next : 0;
      }
      items = items.filter((i) => i.minutes > 0);
    }

    let scheduled = 0;
    let unscheduled = 0;
    let seq = 0;
    const tryPlace = (item: WorkItem, minutes: number, order: number[], seqNo: number): number => {
      let rest = minutes;
      for (const idx of order) {
        if (rest < 5) break;
        const day = eligible[idx];
        let guard = 0;
        while (rest >= 5 && guard++ < 8) {
          const m = day.fit(rest);
          if (m <= 0) break;
          const placed = day.place(m);
          if (!placed) break;
          day.placements.push({ goalIndex, seq: seqNo, goal, item, minutes: m, start: placed.start });
          rest -= m;
          scheduled += m;
        }
      }
      return rest;
    };

    // 3a) Lo que va pegado al examen se reserva primero, desde el último día hacia atrás.
    //     El repaso general va el último día; el simulacro, a ser posible, el día anterior.
    const pinned = items.filter((i) => i.pinned);
    let pinLimit = eligible.length - 1;
    for (const item of [...pinned].reverse()) {
      const seqNo = 1_000_000 + pinned.indexOf(item);
      const order: number[] = [];
      for (let i = pinLimit; i >= 0; i--) order.push(i);
      for (let i = pinLimit + 1; i < eligible.length; i++) order.push(i);
      // El simulacro se intenta hacer de una sentada; el resto, en bloques de sesión.
      const chunks = item.kind === 'mock' ? [item.minutes] : splitChunks(item.minutes, planner.sessionMin);
      for (const chunk of chunks) unscheduled += tryPlace(item, chunk, order, seqNo);
      const used = eligible.findIndex((d) => d.placements.some((p) => p.goalIndex === goalIndex && p.seq === seqNo));
      if (used > 0) pinLimit = Math.min(pinLimit, used - 1);
    }

    // 3b) El resto se reparte de forma uniforme según la capacidad de cada día.
    const flow: { item: WorkItem; minutes: number }[] = [];
    for (const item of items) {
      if (item.pinned) continue;
      for (const chunk of splitChunks(item.minutes, planner.sessionMin)) flow.push({ item, minutes: chunk });
    }
    const flowTotal = flow.reduce((t, c) => t + c.minutes, 0);
    const caps = eligible.map((d) => d.available());
    const capTotal = caps.reduce((t, c) => t + c, 0);
    const cumulative: number[] = [];
    caps.reduce((t, c, i) => (cumulative[i] = t + c), 0);
    let workBefore = 0;
    let minIdx = 0;
    for (const chunk of flow) {
      const fraction = flowTotal > 0 ? (workBefore + chunk.minutes / 2) / flowTotal : 0;
      let target = cumulative.findIndex((c) => c >= fraction * capTotal - 1e-6 && c > 0);
      if (target < 0) target = Math.max(0, eligible.length - 1);
      target = Math.max(target, minIdx);
      const order: number[] = [];
      for (let i = target; i < eligible.length; i++) order.push(i);
      for (let i = target - 1; i >= 0; i--) order.push(i);
      const before = scheduled;
      const rest = eligible.length > 0 ? tryPlace(chunk.item, chunk.minutes, order, seq++) : chunk.minutes;
      unscheduled += rest;
      if (scheduled > before) {
        // Mantiene el orden: lo siguiente no se coloca antes que esto.
        for (let i = eligible.length - 1; i >= minIdx; i--) {
          if (eligible[i].placements.some((p) => p.goalIndex === goalIndex && p.seq === seq - 1)) {
            minIdx = Math.max(minIdx, i);
            break;
          }
        }
      }
      workBefore += chunk.minutes;
    }

    const usage = capacity > 0 ? (scheduled + trimmed + unscheduled) / capacity : Infinity;
    let status: GoalReport['status'] = 'ok';
    let message = `Plan completo: ${fmtDuration(scheduled)} repartidas en ${daysLeft === 1 ? '1 día' : `${daysLeft} días`}.`;
    let suggestion: string | null = null;
    const studyDays = eligible.filter((d) => d.initial > 0 || d.kept > 0).length;

    if (eligible.length === 0 || capacity === 0) {
      status = 'no_time';
      message = `No hay tiempo de estudio disponible antes del ${goal.kind === 'exam' ? 'examen' : 'plazo'}: quedan por planificar ${fmtDuration(required)}.`;
      suggestion = 'Añade disponibilidad esos días o quita días de descanso.';
    } else if (unscheduled >= MIN_CHUNK) {
      status = 'impossible';
      const perDay = Math.max(5, ceil5(unscheduled / Math.max(1, studyDays)));
      message = `No es realista con la disponibilidad actual: hacen falta ${fmtDuration(required)} y solo hay ${fmtDuration(capacity)} libres. Quedan ${fmtDuration(unscheduled)} sin planificar.`;
      suggestion = `Para llegar necesitarías unos ${fmtDuration(perDay)} más al día, empezar por los temas clave o reducir el temario.`;
    } else if (trimmed > 0) {
      status = 'tight';
      message = `Plan muy ajustado: cabe el estudio de todos los temas, pero se han recortado ${fmtDuration(trimmed)} de repasos y ejercicios.`;
      suggestion = 'Si puedes, amplía tu disponibilidad algún día para recuperar los repasos.';
    } else if (usage > TIGHT_RATIO) {
      status = 'tight';
      message = `Plan ajustado: ocupa el ${Math.round(Math.min(usage, 1) * 100)} % de tu tiempo disponible. Cualquier imprevisto te dejará sin margen.`;
      suggestion = 'Intenta no saltarte sesiones o amplía un poco tu disponibilidad.';
    }
    if (goal.note) message += ` ${goal.note}`;

    reports.push({
      ...baseReport,
      scheduledMin: scheduled,
      unscheduledMin: unscheduled >= MIN_CHUNK ? unscheduled : 0,
      trimmedMin: trimmed,
      status,
      message,
      suggestion,
    });
  });

  // 4) Dentro de cada día: lo más difícil primero (si está activado) y sin romper el orden de cada examen.
  const sessions: StudySession[] = [];
  const now = Date.now();
  // Identificadores deterministas: el mismo plan generado en dos dispositivos
  // produce las mismas sesiones, así que al sincronizar no se duplican.
  const reserved = new Set(data.sessions.filter((s) => !isReplaceable(s, today)).map((s) => s.id));
  const counters = new Map<string, number>();
  const nextId = (p: Placement): ID => {
    const base = `auto-${p.goal.id}-${p.item.kind}-${p.item.topicId ?? 'x'}`;
    let n = counters.get(base) ?? 0;
    let id: ID;
    do {
      n += 1;
      id = `${base}-${n}`;
    } while (reserved.has(id));
    counters.set(base, n);
    return id;
  };
  for (const date of dayList) {
    const day = days.get(date)!;
    if (day.placements.length === 0) continue;
    const ordered = [...day.placements].sort(
      (a, b) =>
        (planner.prioritizeHard ? b.goal.difficulty - a.goal.difficulty : 0) ||
        a.goalIndex - b.goalIndex ||
        a.seq - b.seq,
    );
    let finalPlacements = day.placements;
    if (day.timed) {
      const fresh = pristine.get(date)!.clone();
      const repacked: Placement[] = [];
      let ok = true;
      for (const p of ordered) {
        const placed = fresh.place(p.minutes);
        if (!placed) {
          ok = false;
          break;
        }
        repacked.push({ ...p, start: placed.start });
      }
      if (ok) finalPlacements = repacked;
    } else {
      finalPlacements = ordered;
    }
    finalPlacements
      .slice()
      .sort((a, b) => (a.start ?? 0) - (b.start ?? 0))
      .forEach((p, i) => {
        sessions.push(
          newSession({
            id: nextId(p),
            createdAt: now + i,
            title: p.item.title,
            date,
            startTime: p.start === null ? null : minToTime(p.start),
            durationMin: p.minutes,
            kind: p.item.kind,
            subjectId: p.goal.subjectId,
            examId: p.goal.examId,
            topicId: p.item.topicId,
            taskId: p.goal.taskId,
            status: 'planned',
            doneMin: 0,
            auto: true,
            locked: false,
          }),
        );
      });
  }

  const dayLoads: DayLoad[] = dayList.map((date) => {
    const day = days.get(date)!;
    const planned = day.placements.reduce((t, p) => t + p.minutes, 0) + day.kept;
    return { date, capacity: day.initial + day.kept, planned, rest: availabilityFor(planner, date) === 0 };
  });

  const impossible = reports.filter((r) => r.status === 'impossible' || r.status === 'no_time');
  if (impossible.length > 0) {
    warnings.push(
      impossible.length === 1
        ? `No es realista completar todo antes de «${impossible[0].title}».`
        : `No es realista completar todo antes de ${impossible.length} exámenes o entregas.`,
    );
  }
  if (goals.length === 0) {
    warnings.push('No hay exámenes futuros que planificar. Añade un examen con su temario para generar el plan.');
  }

  return { sessions, reports, days: dayLoads, warnings, totalMin: sessions.reduce((t, s) => t + s.durationMin, 0) };
}

/**
 * Sesión automática pendiente que un plan nuevo puede sustituir. El resto
 * (hechas, a medias, fijadas a mano o de días pasados) se conserva siempre.
 */
export function isReplaceable(s: StudySession, today: ISODate): boolean {
  return s.auto && !s.locked && s.status !== 'done' && s.doneMin === 0 && s.date >= today;
}

/** Sesiones de días anteriores que siguen «planificadas»: ni se hicieron ni se marcaron como no hechas. */
export function missedSessions(sessions: StudySession[], today: ISODate): StudySession[] {
  return sessions.filter((s) => s.date < today && s.status === 'planned');
}

/** Minutos planificados y hechos en un rango de fechas. */
export function sessionTotals(sessions: StudySession[], from: ISODate, to: ISODate): { planned: number; done: number } {
  let planned = 0;
  let done = 0;
  for (const s of sessions) {
    if (s.date < from || s.date > to) continue;
    planned += s.durationMin;
    done += s.status === 'done' ? s.doneMin || s.durationMin : s.doneMin;
  }
  return { planned, done };
}
