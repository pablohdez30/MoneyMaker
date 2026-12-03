/**
 * Lógica de la pantalla de tareas: vistas, filtros, agrupación, orden manual
 * y acciones con «deshacer».
 */
import { fileDel } from '@/db/db';
import { addDaysISO, capitalize, friendlyDate, toISO, weekStartISO } from '@/lib/dates';
import { PRIORITIES, priorityInfo } from '@/lib/labels';
import { reorderTasks, setTaskStatus, toggleSubtask } from '@/state/actions';
import { sortSubjects } from '@/state/selectors';
import { commit, getData, type Op } from '@/state/store';
import { toast } from '@/state/ui';
import type { ID, ISODate, Priority, Subject, Task, TaskKind, TaskStatus } from '@/types';

/* ───────────── Preferencias de la vista ───────────── */

export type TaskView = 'today' | 'upcoming' | 'overdue' | 'all' | 'done';
export type TaskSort = 'date' | 'priority' | 'subject' | 'manual';

export interface TaskFilters {
  /** Id de asignatura, `'none'` (sin asignatura) o null (todas). */
  subject: ID | 'none' | null;
  priority: Priority | null;
  kind: TaskKind | null;
  status: TaskStatus | null;
}

export interface TaskPrefs {
  view: TaskView;
  sort: TaskSort;
  filters: TaskFilters;
  filtersOpen: boolean;
}

export const VIEWS: { id: TaskView; label: string; param: string }[] = [
  { id: 'today', label: 'Hoy', param: 'hoy' },
  { id: 'upcoming', label: 'Próximas', param: 'proximas' },
  { id: 'overdue', label: 'Atrasadas', param: 'atrasadas' },
  { id: 'all', label: 'Todas', param: 'todas' },
  { id: 'done', label: 'Completadas', param: 'completadas' },
];

export const SORTS: { id: TaskSort; label: string }[] = [
  { id: 'date', label: 'Fecha' },
  { id: 'priority', label: 'Prioridad' },
  { id: 'subject', label: 'Asignatura' },
  { id: 'manual', label: 'Orden manual' },
];

export const EMPTY_FILTERS: TaskFilters = { subject: null, priority: null, kind: null, status: null };

const PREFS_KEY = 'aula.tasks.prefs';

export function defaultPrefs(): TaskPrefs {
  return { view: 'all', sort: 'date', filters: { ...EMPTY_FILTERS }, filtersOpen: false };
}

export function loadPrefs(): TaskPrefs {
  const d = defaultPrefs();
  try {
    const raw = JSON.parse(localStorage.getItem(PREFS_KEY) ?? 'null') as Partial<TaskPrefs> | null;
    if (!raw || typeof raw !== 'object') return d;
    return {
      view: VIEWS.some((v) => v.id === raw.view) ? (raw.view as TaskView) : d.view,
      sort: SORTS.some((s) => s.id === raw.sort) ? (raw.sort as TaskSort) : d.sort,
      filters: { ...d.filters, ...(raw.filters ?? {}) },
      filtersOpen: !!raw.filtersOpen,
    };
  } catch {
    return d;
  }
}

export function savePrefs(prefs: TaskPrefs): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    /* sin almacenamiento local: las preferencias duran lo que la sesión */
  }
}

export function activeFilterCount(f: TaskFilters): number {
  return [f.subject, f.priority, f.kind, f.status].filter((v) => v !== null).length;
}

/* ───────────── Filtros ───────────── */

/** Minúsculas y sin tildes, para buscar «quimica» y encontrar «Química». */
export function normalizeText(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();
}

/** Filtros que no dependen de la vista (asignatura, prioridad, tipo y texto). */
export function matchesFilters(task: Task, f: TaskFilters, query: string, subjects: Map<ID, Subject>): boolean {
  if (f.subject === 'none' ? task.subjectId !== null : f.subject !== null && task.subjectId !== f.subject) return false;
  if (f.priority && task.priority !== f.priority) return false;
  if (f.kind && task.kind !== f.kind) return false;
  const q = normalizeText(query);
  if (q) {
    const haystack = normalizeText(
      [
        task.title,
        task.description,
        task.subjectId ? (subjects.get(task.subjectId)?.name ?? '') : '',
        ...task.subtasks.map((s) => s.title),
        ...task.links.map((l) => l.label),
      ].join(' \n '),
    );
    if (!q.split(/\s+/).every((word) => haystack.includes(word))) return false;
  }
  return true;
}

/** ¿Pertenece la tarea a la vista? Sin filtro de estado, las vistas por fecha ocultan las completadas. */
export function inView(task: Task, view: TaskView, today: ISODate, status: TaskStatus | null): boolean {
  if (view === 'done') return task.status === 'done';
  const statusOk = status ? task.status === status : view === 'all' || task.status !== 'done';
  if (!statusOk) return false;
  switch (view) {
    case 'today':
      return task.dueDate === today;
    case 'upcoming':
      return !!task.dueDate && task.dueDate > today;
    case 'overdue':
      return task.status !== 'done' && !!task.dueDate && task.dueDate < today;
    default:
      return true;
  }
}

/* ───────────── Orden ───────────── */

export function byManualOrder(a: Task, b: Task): number {
  return a.order - b.order || a.createdAt - b.createdAt || a.id.localeCompare(b.id);
}

export function byDate(a: Task, b: Task): number {
  if (a.dueDate !== b.dueDate) {
    if (!a.dueDate) return 1;
    if (!b.dueDate) return -1;
    return a.dueDate.localeCompare(b.dueDate);
  }
  if (a.dueTime !== b.dueTime) {
    if (!a.dueTime) return 1;
    if (!b.dueTime) return -1;
    return a.dueTime.localeCompare(b.dueTime);
  }
  return priorityInfo(a.priority).rank - priorityInfo(b.priority).rank || byManualOrder(a, b);
}

function byCompletion(a: Task, b: Task): number {
  return (b.completedAt ?? b.updatedAt) - (a.completedAt ?? a.updatedAt);
}

/* ───────────── Agrupación ───────────── */

export interface TaskGroup {
  id: string;
  label: string;
  tone?: 'danger' | 'muted';
  /** Punto de color junto al título (prioridad o asignatura). */
  color?: string;
  tasks: Task[];
  collapsed?: boolean;
  /** Solo en orden manual: la lista se puede reordenar arrastrando. */
  sortable?: boolean;
}

function dateBucket(task: Task, today: ISODate): { id: string; label: string; rank: number; tone?: 'danger' } {
  const d = task.dueDate;
  if (!d) return { id: 'nodate', label: 'Sin fecha', rank: 6 };
  if (d < today) return { id: 'overdue', label: 'Atrasadas', rank: 0, tone: 'danger' };
  if (d === today) return { id: 'today', label: 'Hoy', rank: 1 };
  if (d === addDaysISO(today, 1)) return { id: 'tomorrow', label: 'Mañana', rank: 2 };
  const weekEnd = addDaysISO(weekStartISO(today), 6);
  if (d <= weekEnd) return { id: 'week', label: 'Esta semana', rank: 3 };
  if (d <= addDaysISO(weekEnd, 7)) return { id: 'nextweek', label: 'Próxima semana', rank: 4 };
  return { id: 'later', label: 'Más adelante', rank: 5 };
}

/**
 * Reparte las tareas (ya filtradas) en grupos según el criterio de orden.
 * Las completadas van siempre a un grupo propio al final.
 */
export function groupTasks(
  tasks: Task[],
  sort: TaskSort,
  view: TaskView,
  today: ISODate,
  subjects: Map<ID, Subject>,
): TaskGroup[] {
  if (view === 'done') {
    const map = new Map<string, Task[]>();
    for (const t of [...tasks].sort(byCompletion)) {
      const day = toISO(new Date(t.completedAt ?? t.updatedAt));
      const list = map.get(day);
      if (list) list.push(t);
      else map.set(day, [t]);
    }
    return Array.from(map, ([day, list]) => ({ id: `done-${day}`, label: capitalize(friendlyDate(day, today)), tasks: list }));
  }

  const open = tasks.filter((t) => t.status !== 'done');
  const done = tasks.filter((t) => t.status === 'done').sort(byCompletion);
  const groups: TaskGroup[] = [];

  if (sort === 'manual') {
    if (open.length) groups.push({ id: 'manual', label: 'Pendientes', tasks: [...open].sort(byManualOrder), sortable: true });
  } else if (sort === 'priority') {
    for (const p of PRIORITIES) {
      const list = open.filter((t) => t.priority === p.id).sort(byDate);
      if (list.length) groups.push({ id: `prio-${p.id}`, label: p.label, color: p.color, tasks: list });
    }
  } else if (sort === 'subject') {
    const used = new Set(open.map((t) => t.subjectId).filter((id): id is ID => !!id && subjects.has(id)));
    for (const s of sortSubjects([...used].map((id) => subjects.get(id) as Subject))) {
      const list = open.filter((t) => t.subjectId === s.id).sort(byDate);
      groups.push({ id: `sub-${s.id}`, label: s.name || 'Sin nombre', color: s.color, tasks: list });
    }
    const rest = open.filter((t) => !t.subjectId || !subjects.has(t.subjectId)).sort(byDate);
    if (rest.length) groups.push({ id: 'sub-none', label: 'Sin asignatura', tasks: rest });
  } else {
    const buckets = new Map<string, TaskGroup & { rank: number }>();
    for (const t of [...open].sort(byDate)) {
      const b = dateBucket(t, today);
      const g = buckets.get(b.id);
      if (g) g.tasks.push(t);
      else buckets.set(b.id, { id: b.id, label: b.label, tone: b.tone, rank: b.rank, tasks: [t] });
    }
    groups.push(...[...buckets.values()].sort((a, b) => a.rank - b.rank).map(({ rank: _rank, ...g }) => g));
  }

  if (done.length) {
    groups.push({ id: 'done', label: 'Completadas', tone: 'muted', tasks: done, collapsed: groups.length > 0 });
  }
  return groups;
}

/* ───────────── Resumen ───────────── */

export interface TaskStats {
  dueToday: number;
  overdue: number;
  open: number;
  inProgress: number;
  doneThisWeek: number;
  /** De 0 a 1: completadas esta semana frente a todo lo que tocaba hasta el domingo. */
  weekProgress: number;
  weekTotal: number;
}

export function computeStats(tasks: Task[], today: ISODate): TaskStats {
  const monday = weekStartISO(today);
  const sunday = addDaysISO(monday, 6);
  const mondayMs = new Date(`${monday}T00:00:00`).getTime();
  let dueToday = 0;
  let overdue = 0;
  let open = 0;
  let inProgress = 0;
  let doneThisWeek = 0;
  let pendingThisWeek = 0;
  for (const t of tasks) {
    if (t.status === 'done') {
      if ((t.completedAt ?? 0) >= mondayMs) doneThisWeek += 1;
      continue;
    }
    open += 1;
    if (t.status === 'in_progress') inProgress += 1;
    if (t.dueDate === today) dueToday += 1;
    if (t.dueDate && t.dueDate < today) overdue += 1;
    if (t.dueDate && t.dueDate <= sunday) pendingThisWeek += 1;
  }
  const weekTotal = doneThisWeek + pendingThisWeek;
  return { dueToday, overdue, open, inProgress, doneThisWeek, weekTotal, weekProgress: weekTotal ? doneThisWeek / weekTotal : 0 };
}

/* ───────────── Orden manual ───────────── */

/**
 * Guarda el nuevo orden de las tareas visibles sin descolocar las que están
 * ocultas por los filtros: cada tarea oculta conserva su hueco en la lista global.
 */
export function applyManualOrder(visibleOrderedIds: ID[]): void {
  const all = [...getData().tasks].sort(byManualOrder);
  const visible = new Set(visibleOrderedIds);
  let i = 0;
  reorderTasks(all.map((t) => (visible.has(t.id) ? visibleOrderedIds[i++] : t.id)));
}

/* ───────────── Acciones con «deshacer» ───────────── */

const titleOf = (task: Task) => task.title.trim() || 'Sin título';

/** Completa una tarea y avisa (las recurrentes saltan a su siguiente fecha). */
export function completeTask(task: Task): void {
  const prevIds = new Set(getData().tasks.map((t) => t.id));
  setTaskStatus(task.id, 'done');
  announceCompletion(task, prevIds, 'Tarea completada');
}

/** Marca o desmarca una subtarea; si era la última, avisa de que la tarea queda completada. */
export function toggleSubtaskWithFeedback(task: Task, subtaskId: ID): void {
  const prevIds = new Set(getData().tasks.map((t) => t.id));
  toggleSubtask(task.id, subtaskId);
  const now = getData().tasks.find((t) => t.id === task.id);
  const completed = task.status !== 'done' && (now?.status === 'done' || getData().tasks.some((t) => !prevIds.has(t.id)));
  if (completed) announceCompletion(task, prevIds, 'Todas las subtareas hechas: tarea completada');
}

function announceCompletion(before: Task, prevIds: Set<ID>, message: string): void {
  const tasks = getData().tasks;
  const now = tasks.find((t) => t.id === before.id);
  const added = tasks.filter((t) => !prevIds.has(t.id));
  const undo = () => {
    const ops: Op[] = added.map((t) => ({ c: 'tasks', del: t.id }));
    ops.push({ c: 'tasks', put: before });
    commit(ops);
  };
  const advanced = !!before.recurrence && !!now && now.status !== 'done' && !!now.dueDate && now.dueDate !== before.dueDate;
  toast(
    advanced ? `Completada. Se repite: la siguiente es ${friendlyDate(now.dueDate as ISODate).toLowerCase()}.` : message,
    { type: 'success', action: { label: 'Deshacer', onClick: undo } },
  );
}

/**
 * Elimina una tarea (y sus sesiones de estudio pendientes) con opción de
 * deshacer. Los archivos adjuntos se borran del dispositivo cuando ya no se
 * puede deshacer, y solo si ninguna otra tarea los usa (las copias que deja
 * una tarea repetida al completarse comparten adjuntos con ella).
 */
export function removeTaskWithUndo(task: Task): void {
  const sessions = getData().sessions.filter((s) => s.taskId === task.id && s.status !== 'done');
  const ops: Op[] = [{ c: 'tasks', del: task.id }];
  for (const s of sessions) ops.push({ c: 'sessions', del: s.id });
  commit(ops);

  let undone = false;
  const duration = 7000;
  const timer = setTimeout(() => {
    if (!undone) purgeOrphanFiles(task.attachments.map((a) => a.id));
  }, duration + 1500);
  toast(`«${titleOf(task)}» eliminada`, {
    duration,
    action: {
      label: 'Deshacer',
      onClick: () => {
        undone = true;
        clearTimeout(timer);
        const restore: Op[] = [{ c: 'tasks', put: task }];
        for (const s of sessions) restore.push({ c: 'sessions', put: s });
        commit(restore);
      },
    },
  });
}

/** Borra del dispositivo los adjuntos que ya no pertenecen a ninguna tarea. */
export function purgeOrphanFiles(ids: ID[]): void {
  if (ids.length === 0) return;
  const used = new Set(getData().tasks.flatMap((t) => t.attachments.map((a) => a.id)));
  for (const id of ids) if (!used.has(id)) void fileDel(id).catch(() => undefined);
}
