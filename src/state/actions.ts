/**
 * Acciones de dominio. Son la única vía por la que la interfaz modifica datos:
 * aquí viven las reglas que mantienen coherentes unas pantallas con otras
 * (p. ej. cambiar la fecha de un examen actualiza su nota pendiente vinculada).
 */
import { fileDel } from '@/db/db';
import { addDaysISO, diffDays, minToTime, timeToMin, todayISO } from '@/lib/dates';
import { uid } from '@/lib/format';
import { isReplaceable } from '@/lib/planner';
import { nextOccurrence } from '@/lib/recurrence';
import type { CalEntry } from '@/lib/calendar';
import type {
  CalEvent,
  Course,
  Exam,
  GradeItem,
  HHMM,
  ID,
  ISODate,
  Settings,
  StudyLog,
  StudySession,
  Subject,
  Task,
  TaskStatus,
  TopicStatus,
} from '@/types';
import { defaultPeriodConfig, newGrade, newLog, newTask } from './defaults';
import { commit, getData, type Op } from './store';

/* ───────────────────────────── Ajustes ───────────────────────────── */

export function updateSettings(patch: Partial<Settings> | ((s: Settings) => Settings)): void {
  const current = getData().settings;
  const next = typeof patch === 'function' ? patch(current) : { ...current, ...patch };
  commit([{ c: 'settings', put: { ...next, id: 'main' } }]);
}

/* ───────────────────────────── Cursos ───────────────────────────── */

export function saveCourse(course: Course): void {
  const data = getData();
  const prev = data.courses.find((c) => c.id === course.id);
  const ops: Op[] = [{ c: 'courses', put: course }];
  const ids = new Set(course.periods.map((p) => p.id));
  const removed = new Set((prev?.periods ?? []).filter((p) => !ids.has(p.id)).map((p) => p.id));

  for (const subject of data.subjects) {
    if (subject.courseId !== course.id) continue;
    const periods = { ...subject.grading.periods };
    let changed = false;
    for (const pid of removed) {
      if (pid in periods) {
        delete periods[pid];
        changed = true;
      }
    }
    for (const p of course.periods) {
      if (!(p.id in periods)) {
        periods[p.id] = defaultPeriodConfig(p.defaultWeight);
        changed = true;
      }
    }
    if (changed) ops.push({ c: 'subjects', put: { ...subject, grading: { ...subject.grading, periods } } });
  }
  if (removed.size) {
    const subjectIds = new Set(data.subjects.filter((s) => s.courseId === course.id).map((s) => s.id));
    for (const g of data.grades) {
      if (subjectIds.has(g.subjectId) && removed.has(g.periodId)) ops.push({ c: 'grades', del: g.id });
    }
  }
  if (!data.settings.activeCourseId) ops.push({ c: 'settings', put: { ...data.settings, activeCourseId: course.id } });
  commit(ops);
}

export function setActiveCourse(id: ID): void {
  updateSettings({ activeCourseId: id });
}

/** Borra un curso con todas sus asignaturas. Devuelve false si es el único curso. */
export function deleteCourse(id: ID): boolean {
  const data = getData();
  if (data.courses.length <= 1) return false;
  const ops: Op[] = [];
  for (const s of data.subjects) if (s.courseId === id) ops.push(...subjectCascade(s.id));
  ops.push({ c: 'courses', del: id });
  if (data.settings.activeCourseId === id) {
    const other = data.courses.filter((c) => c.id !== id).sort((a, b) => b.startDate.localeCompare(a.startDate))[0];
    ops.push({ c: 'settings', put: { ...data.settings, activeCourseId: other.id } });
  }
  commit(ops);
  return true;
}

/* ───────────────────────────── Asignaturas ───────────────────────────── */

export function saveSubject(subject: Subject): void {
  const data = getData();
  const ops: Op[] = [{ c: 'subjects', put: subject }];
  // Si se ha eliminado una categoría, sus notas quedan sin categoría: las borramos.
  const prev = data.subjects.find((s) => s.id === subject.id);
  if (prev) {
    const valid = new Set<string>();
    for (const cfg of Object.values(subject.grading.periods)) for (const c of cfg.categories) valid.add(c.id);
    for (const g of data.grades) {
      if (g.subjectId === subject.id && g.categoryId && !valid.has(g.categoryId)) ops.push({ c: 'grades', del: g.id });
    }
    // Y los temas eliminados dejan de entrar en los exámenes.
    const topicIds = new Set(subject.topics.map((t) => t.id));
    for (const exam of data.exams) {
      if (exam.subjectId !== subject.id) continue;
      const kept = exam.topicIds.filter((t) => topicIds.has(t));
      if (kept.length !== exam.topicIds.length) ops.push({ c: 'exams', put: { ...exam, topicIds: kept } });
    }
  }
  commit(ops);
}

function subjectCascade(subjectId: ID): Op[] {
  const data = getData();
  const ops: Op[] = [];
  for (const g of data.grades) if (g.subjectId === subjectId) ops.push({ c: 'grades', del: g.id });
  const examIds = new Set<ID>();
  for (const e of data.exams) {
    if (e.subjectId === subjectId) {
      examIds.add(e.id);
      ops.push({ c: 'exams', del: e.id });
    }
  }
  for (const s of data.sessions) {
    if (s.subjectId !== subjectId && !(s.examId && examIds.has(s.examId))) continue;
    if (s.status === 'done') ops.push({ c: 'sessions', put: { ...s, subjectId: null, examId: null, topicId: null } });
    else ops.push({ c: 'sessions', del: s.id });
  }
  for (const t of data.tasks) if (t.subjectId === subjectId) ops.push({ c: 'tasks', put: { ...t, subjectId: null } });
  for (const e of data.events) if (e.subjectId === subjectId) ops.push({ c: 'events', put: { ...e, subjectId: null } });
  for (const l of data.logs) {
    if (l.subjectId === subjectId) ops.push({ c: 'logs', put: { ...l, subjectId: null, topicId: null } });
  }
  ops.push({ c: 'subjects', del: subjectId });
  return ops;
}

/** Borra la asignatura con sus notas, exámenes y sesiones pendientes. Tareas y eventos se conservan sin asignatura. */
export function deleteSubject(id: ID): void {
  commit(subjectCascade(id));
}

export function setTopicStatus(subjectId: ID, topicId: ID, status: TopicStatus): void {
  const subject = getData().subjects.find((s) => s.id === subjectId);
  if (!subject) return;
  commit([
    {
      c: 'subjects',
      put: { ...subject, topics: subject.topics.map((t) => (t.id === topicId ? { ...t, status } : t)) },
    },
  ]);
}

/* ───────────────────────────── Tareas ───────────────────────────── */

/** Progreso de 0 a 1: subtareas hechas, o el estado si no tiene subtareas. */
export function taskProgress(task: Pick<Task, 'subtasks' | 'status'>): number {
  if (task.status === 'done') return 1;
  if (task.subtasks.length === 0) return 0;
  return task.subtasks.filter((s) => s.done).length / task.subtasks.length;
}

function withCompletion(task: Task): Task {
  if (task.status === 'done') return { ...task, completedAt: task.completedAt ?? Date.now() };
  return { ...task, completedAt: null };
}

export function saveTask(task: Task): void {
  commit([{ c: 'tasks', put: withCompletion(task) }]);
}

/**
 * Cambia el estado. Al completar una tarea recurrente se guarda una copia
 * completada (historial) y la tarea salta a su siguiente fecha.
 */
export function setTaskStatus(id: ID, status: TaskStatus): void {
  const task = getData().tasks.find((t) => t.id === id);
  if (!task || task.status === status) return;
  if (status === 'done' && task.recurrence && task.dueDate) {
    const today = todayISO();
    let next = nextOccurrence(task.dueDate, task.recurrence, task.dueDate);
    // Si llevaba varias repeticiones de retraso, saltamos hasta la primera futura.
    let guard = 0;
    while (next && next < today && guard++ < 500) next = nextOccurrence(task.dueDate, task.recurrence, next);
    if (next) {
      const shift = diffDays(next, task.dueDate);
      const history: Task = {
        ...task,
        id: uid(),
        createdAt: Date.now(),
        recurrence: null,
        status: 'done',
        completedAt: Date.now(),
        subtasks: task.subtasks.map((s) => ({ ...s, done: true })),
        reminders: [],
      };
      const advanced: Task = {
        ...task,
        status: 'pending',
        completedAt: null,
        dueDate: next,
        startDate: task.startDate ? addDaysISO(task.startDate, shift) : null,
        subtasks: task.subtasks.map((s) => ({ ...s, done: false })),
      };
      commit([
        { c: 'tasks', put: history },
        { c: 'tasks', put: advanced },
      ]);
      return;
    }
  }
  let subtasks = task.subtasks;
  if (status === 'done') subtasks = subtasks.map((s) => ({ ...s, done: true }));
  commit([{ c: 'tasks', put: withCompletion({ ...task, status, subtasks }) }]);
}

/** Marca/desmarca una subtarea y ajusta el estado de la tarea según el progreso. */
export function toggleSubtask(taskId: ID, subtaskId: ID): void {
  const task = getData().tasks.find((t) => t.id === taskId);
  if (!task) return;
  const subtasks = task.subtasks.map((s) => (s.id === subtaskId ? { ...s, done: !s.done } : s));
  const doneCount = subtasks.filter((s) => s.done).length;
  if (doneCount === subtasks.length && subtasks.length > 0) {
    commit([{ c: 'tasks', put: { ...task, subtasks } }]);
    setTaskStatus(taskId, 'done');
    return;
  }
  const status: TaskStatus = doneCount > 0 ? 'in_progress' : task.status === 'done' ? 'pending' : task.status;
  commit([{ c: 'tasks', put: withCompletion({ ...task, subtasks, status }) }]);
}

export function duplicateTask(id: ID): Task | null {
  const task = getData().tasks.find((t) => t.id === id);
  if (!task) return null;
  const copy = newTask({
    ...task,
    id: uid(),
    createdAt: Date.now(),
    title: `${task.title} (copia)`,
    status: 'pending',
    completedAt: null,
    order: task.order + 0.5,
    subtasks: task.subtasks.map((s) => ({ ...s, id: uid(), done: false })),
    reminders: task.reminders.map((r) => ({ ...r, id: uid() })),
    links: task.links.map((l) => ({ ...l, id: uid() })),
    // Los adjuntos no se duplican: su contenido pertenece a la tarea original.
    attachments: [],
  });
  commit([{ c: 'tasks', put: copy }]);
  return copy;
}

export function deleteTask(id: ID): void {
  const data = getData();
  const task = data.tasks.find((t) => t.id === id);
  if (!task) return;
  const ops: Op[] = [{ c: 'tasks', del: id }];
  for (const s of data.sessions) {
    if (s.taskId === id && s.status !== 'done') ops.push({ c: 'sessions', del: s.id });
  }
  commit(ops);
  for (const a of task.attachments) void fileDel(a.id).catch(() => undefined);
}

/** Guarda la ordenación manual: `orderedIds` es la lista visible ya reordenada. */
export function reorderTasks(orderedIds: ID[]): void {
  const byId = new Map(getData().tasks.map((t) => [t.id, t]));
  const ops: Op[] = [];
  orderedIds.forEach((id, index) => {
    const t = byId.get(id);
    if (t && t.order !== index) ops.push({ c: 'tasks', put: { ...t, order: index } });
  });
  commit(ops);
}

/* ───────────────────────────── Eventos ───────────────────────────── */

export function saveEvent(event: CalEvent): void {
  commit([{ c: 'events', put: event }]);
}

export function deleteEvent(id: ID): void {
  commit([{ c: 'events', del: id }]);
}

/** Quita una sola fecha de un evento repetido. */
export function deleteEventOccurrence(id: ID, date: ISODate): void {
  const ev = getData().events.find((e) => e.id === id);
  if (!ev) return;
  commit([{ c: 'events', put: { ...ev, exceptions: [...new Set([...ev.exceptions, date])] } }]);
}

/* ───────────────────────────── Exámenes ───────────────────────────── */

export interface ExamGradeLink {
  periodId: ID;
  categoryId: ID;
}

export function gradeForExam(examId: ID): GradeItem | undefined {
  return getData().grades.find((g) => g.examId === examId);
}

/**
 * Guarda un examen. `link`:
 *  - objeto → crea (o mueve) su nota pendiente en Notas;
 *  - null → quita el vínculo (borra la nota si aún estaba pendiente);
 *  - undefined → no toca el vínculo.
 * La nota vinculada hereda siempre nombre y fecha del examen.
 */
export function saveExam(exam: Exam, link?: ExamGradeLink | null): void {
  const data = getData();
  const ops: Op[] = [{ c: 'exams', put: exam }];
  const linked = data.grades.find((g) => g.examId === exam.id);
  const prev = data.exams.find((e) => e.id === exam.id);
  if (linked) {
    if (link === null || (exam.subjectId !== linked.subjectId && link === undefined)) {
      if (linked.score === null) ops.push({ c: 'grades', del: linked.id });
      else ops.push({ c: 'grades', put: { ...linked, examId: null } });
    } else {
      const renamed = !prev || linked.name === prev.title || linked.name === '';
      ops.push({
        c: 'grades',
        put: {
          ...linked,
          date: exam.date,
          name: renamed ? exam.title : linked.name,
          subjectId: exam.subjectId ?? linked.subjectId,
          periodId: link?.periodId ?? linked.periodId,
          categoryId: link?.categoryId ?? linked.categoryId,
        },
      });
    }
  } else if (link && exam.subjectId) {
    const subject = data.subjects.find((s) => s.id === exam.subjectId);
    const course = data.courses.find((c) => c.id === subject?.courseId);
    ops.push({
      c: 'grades',
      put: newGrade({
        subjectId: exam.subjectId,
        periodId: link.periodId,
        categoryId: link.categoryId,
        name: exam.title,
        date: exam.date,
        maxScore: course?.scaleMax ?? 10,
        examId: exam.id,
      }),
    });
  }
  // Si el examen cambia de asignatura, sus sesiones planificadas ya no valen.
  if (prev && prev.subjectId !== exam.subjectId) {
    for (const s of data.sessions) {
      if (s.examId === exam.id && s.status !== 'done') ops.push({ c: 'sessions', del: s.id });
    }
  }
  commit(ops);
}

export function deleteExam(id: ID): void {
  const data = getData();
  const ops: Op[] = [{ c: 'exams', del: id }];
  for (const s of data.sessions) {
    if (s.examId !== id) continue;
    if (s.status === 'done') ops.push({ c: 'sessions', put: { ...s, examId: null } });
    else ops.push({ c: 'sessions', del: s.id });
  }
  const linked = data.grades.find((g) => g.examId === id);
  if (linked) {
    if (linked.score === null) ops.push({ c: 'grades', del: linked.id });
    else ops.push({ c: 'grades', put: { ...linked, examId: null } });
  }
  commit(ops);
}

/* ───────────────────────────── Notas ───────────────────────────── */

export function saveGrade(item: GradeItem): void {
  commit([{ c: 'grades', put: item }]);
}

export function deleteGrade(id: ID): void {
  const data = getData();
  const ops: Op[] = [{ c: 'grades', del: id }];
  // Las recuperaciones de esa nota dejan de tener sentido.
  for (const g of data.grades) {
    if (g.recovery?.target === 'item' && g.recovery.itemId === id) ops.push({ c: 'grades', del: g.id });
  }
  commit(ops);
}

/* ───────────────────────────── Sesiones de estudio ───────────────────────────── */

export function saveSession(session: StudySession): void {
  commit([{ c: 'sessions', put: session }]);
}

export function deleteSession(id: ID): void {
  const data = getData();
  const ops: Op[] = [{ c: 'sessions', del: id }];
  for (const l of data.logs) if (l.sessionId === id && l.source === 'session') ops.push({ c: 'logs', del: l.id });
  commit(ops);
}

/**
 * Cambia el estado de una sesión.
 *  - `done`: registra el tiempo real (si no lo registró ya el temporizador) y
 *    actualiza el estado del tema.
 *  - `skipped`: «no la terminé»; `doneMin` conserva lo que sí se hizo.
 *  - `planned`: deshace lo anterior.
 */
export function setSessionStatus(id: ID, status: StudySession['status'], doneMin?: number): void {
  const data = getData();
  const session = data.sessions.find((s) => s.id === id);
  if (!session) return;
  const ops: Op[] = [];
  const autoLogs = data.logs.filter((l) => l.sessionId === id && l.source === 'session');
  const timerMin = data.logs
    .filter((l) => l.sessionId === id && l.source !== 'session')
    .reduce((t, l) => t + l.minutes, 0);

  let done = session.doneMin;
  if (status === 'done') done = Math.max(1, Math.round(doneMin ?? session.durationMin));
  else if (status === 'planned') done = 0;
  else done = Math.max(0, Math.min(session.durationMin, Math.round(doneMin ?? session.doneMin)));

  ops.push({ c: 'sessions', put: { ...session, status, doneMin: done } });

  // Tiempo real: lo completado menos lo que ya registró el temporizador.
  for (const l of autoLogs) ops.push({ c: 'logs', del: l.id });
  const missing = Math.round(done - timerMin);
  if (status !== 'planned' && missing > 0) {
    ops.push({
      c: 'logs',
      put: newLog({
        subjectId: session.subjectId,
        topicId: session.topicId,
        sessionId: session.id,
        date: session.date,
        startedAt: Date.now(),
        minutes: missing,
        source: 'session',
      }),
    });
  }

  // Estado del tema.
  if (status === 'done' && session.topicId && session.subjectId) {
    const subject = data.subjects.find((s) => s.id === session.subjectId);
    const topic = subject?.topics.find((t) => t.id === session.topicId);
    if (subject && topic) {
      let next: TopicStatus = topic.status;
      if (session.kind === 'study') {
        const morePending = data.sessions.some(
          (s) => s.id !== id && s.topicId === topic.id && s.kind === 'study' && s.status === 'planned',
        );
        if (topic.status === 'not_started' || topic.status === 'in_progress') {
          next = morePending ? 'in_progress' : 'studied';
        }
      } else if (session.kind === 'review' && topic.status === 'needs_review') {
        next = 'studied';
      }
      if (next !== topic.status) {
        ops.push({
          c: 'subjects',
          put: { ...subject, topics: subject.topics.map((t) => (t.id === topic.id ? { ...t, status: next } : t)) },
        });
      }
    }
  }
  commit(ops);
}

function sameSession(a: StudySession, b: StudySession): boolean {
  return (
    a.date === b.date &&
    a.startTime === b.startTime &&
    a.durationMin === b.durationMin &&
    a.title === b.title &&
    a.kind === b.kind &&
    a.subjectId === b.subjectId &&
    a.examId === b.examId &&
    a.topicId === b.topicId &&
    a.taskId === b.taskId &&
    a.status === b.status
  );
}

/**
 * Sustituye el plan automático por uno nuevo.
 *  - Las sesiones hechas y las fijadas por el usuario no se tocan.
 *  - Las automáticas de días pasados que no se hicieron, y las que se quedaron
 *    a medias, se conservan como «no completadas» (con los minutos que sí se
 *    hicieron): así no se pierde el progreso ni el historial de lo planificado.
 *  - El resto de sesiones automáticas pendientes se sustituye por las nuevas.
 */
export function replaceAutoSessions(next: StudySession[]): void {
  const data = getData();
  const today = todayISO();
  const ops: Op[] = [];
  const incoming = new Map(next.map((s) => [s.id, s]));
  const unchanged = new Set<ID>();
  for (const s of data.sessions) {
    if (!s.auto || s.locked || s.status === 'done') continue;
    if (isReplaceable(s, today)) {
      const same = incoming.get(s.id);
      if (!same) ops.push({ c: 'sessions', del: s.id });
      else if (sameSession(s, same)) unchanged.add(s.id);
    } else if (s.status !== 'skipped') {
      ops.push({ c: 'sessions', put: { ...s, status: 'skipped' } });
    }
  }
  // Solo se escriben las sesiones nuevas o que han cambiado (menos tráfico al sincronizar).
  for (const s of next) if (!unchanged.has(s.id)) ops.push({ c: 'sessions', put: s });
  commit(ops);
}

/** Borra todas las sesiones automáticas que aún no se han hecho. */
export function clearAutoSessions(): void {
  replaceAutoSessions([]);
}

/* ───────────────────────────── Tiempo real de estudio ───────────────────────────── */

export function addLog(partial: Partial<StudyLog>): StudyLog {
  const log = newLog(partial);
  commit([{ c: 'logs', put: log }]);
  return log;
}

export function deleteLog(id: ID): void {
  commit([{ c: 'logs', del: id }]);
}

/* ───────────────────────────── Calendario ───────────────────────────── */

/**
 * Mueve una entrada del calendario a otro día (y, opcionalmente, a otra hora).
 * Modifica el registro original, por lo que el cambio se ve en toda la app.
 * Devuelve false si la entrada no se puede mover.
 */
export function moveEntry(
  entry: Pick<CalEntry, 'source' | 'refId' | 'date' | 'start' | 'end' | 'recurring' | 'movable'>,
  date: ISODate,
  start?: HHMM | null,
): boolean {
  if (!entry.movable) return false;
  const data = getData();
  const duration = entry.start && entry.end ? Math.max(15, timeToMin(entry.end) - timeToMin(entry.start)) : null;
  const endFor = (s: HHMM, fallback: number) => minToTime(Math.min(24 * 60 - 1, timeToMin(s) + (duration ?? fallback)));

  if (entry.source === 'task') {
    const task = data.tasks.find((t) => t.id === entry.refId);
    if (!task) return false;
    const next: Task = { ...task, dueDate: date };
    if (start !== undefined) next.dueTime = start;
    if (next.startDate && next.startDate > date) next.startDate = date;
    commit([{ c: 'tasks', put: next }]);
    return true;
  }
  if (entry.source === 'exam') {
    const exam = data.exams.find((e) => e.id === entry.refId);
    if (!exam) return false;
    saveExam({ ...exam, date, time: start !== undefined ? start : exam.time });
    return true;
  }
  if (entry.source === 'session') {
    const session = data.sessions.find((s) => s.id === entry.refId);
    if (!session) return false;
    commit([
      {
        c: 'sessions',
        put: { ...session, date, startTime: start !== undefined ? start : session.startTime, locked: true },
      },
    ]);
    return true;
  }
  if (entry.source === 'event') {
    const ev = data.events.find((e) => e.id === entry.refId);
    if (!ev) return false;
    const moved: CalEvent = { ...ev, date };
    if (start !== undefined) {
      if (start === null) {
        moved.allDay = true;
        moved.startTime = null;
        moved.endTime = null;
      } else {
        moved.allDay = false;
        moved.startTime = start;
        moved.endTime = endFor(start, 60);
      }
    }
    if (ev.recurrence) {
      // Solo se mueve esta ocurrencia: se excluye de la serie y se crea un evento suelto.
      commit([
        { c: 'events', put: { ...ev, exceptions: [...new Set([...ev.exceptions, entry.date])] } },
        { c: 'events', put: { ...moved, id: uid(), createdAt: Date.now(), recurrence: null, exceptions: [] } },
      ]);
    } else {
      commit([{ c: 'events', put: moved }]);
    }
    return true;
  }
  return false;
}
