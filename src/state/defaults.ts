/**
 * Valores por defecto y "fábricas" de entidades.
 *
 * Las funciones `normalize*` rellenan los campos que falten con su valor por
 * defecto. Se aplican a todo lo que se lee de IndexedDB, de una copia de
 * seguridad o del servidor, de modo que los datos creados con una versión
 * anterior de la app siguen siendo válidos tras actualizarla.
 */
import { uid } from '@/lib/format';
import { todayISO } from '@/lib/dates';
import type {
  CalEvent,
  Collection,
  CollectionMap,
  Course,
  Exam,
  GradeCategory,
  GradeItem,
  GradingConfig,
  ID,
  NotificationSettings,
  Period,
  PeriodConfig,
  PlannerSettings,
  Reminder,
  Settings,
  StudyLog,
  StudySession,
  Subject,
  Task,
  Topic,
  WidgetId,
} from '@/types';

export const APP_NAME = 'Aula';
export const APP_VERSION = '1.0.0';

export const ACCENTS: { name: string; value: string }[] = [
  { name: 'Azul', value: '#3b6ef5' },
  { name: 'Índigo', value: '#5b5bd6' },
  { name: 'Violeta', value: '#8e4ec6' },
  { name: 'Rosa', value: '#d6409f' },
  { name: 'Rojo', value: '#e5484d' },
  { name: 'Naranja', value: '#e8590c' },
  { name: 'Ámbar', value: '#c98a00' },
  { name: 'Verde', value: '#2f9e6b' },
  { name: 'Turquesa', value: '#0f9aa8' },
  { name: 'Grafito', value: '#52525b' },
];

export const SUBJECT_COLORS: string[] = [
  '#e5484d',
  '#e8590c',
  '#d9a000',
  '#5c9e31',
  '#2f9e6b',
  '#0f9aa8',
  '#3b82f6',
  '#5b5bd6',
  '#8e4ec6',
  '#d6409f',
  '#a1785a',
  '#64748b',
];

export const CATEGORY_PRESETS = [
  'Exámenes parciales',
  'Examen global',
  'Trabajos',
  'Actividades',
  'Prácticas',
  'Proyectos',
  'Participación',
];

export const WIDGETS: { id: WidgetId; label: string; description: string }[] = [
  { id: 'summary', label: 'Resumen del día', description: 'Contadores de tareas, exámenes y horas de estudio.' },
  { id: 'quick', label: 'Acceso rápido', description: 'Botones para añadir tareas, exámenes y notas.' },
  { id: 'today', label: 'Tareas de hoy', description: 'Tareas pendientes con fecha de hoy.' },
  { id: 'overdue', label: 'Tareas atrasadas', description: 'Tareas cuya fecha límite ya ha pasado.' },
  { id: 'exams', label: 'Próximos exámenes', description: 'Exámenes con los días que faltan.' },
  { id: 'plan', label: 'Plan de estudio de hoy', description: 'Sesiones y horas de estudio planificadas.' },
  { id: 'progress', label: 'Progreso diario y semanal', description: 'Anillos de progreso de tareas y estudio.' },
  { id: 'average', label: 'Media académica', description: 'Media actual de todas las asignaturas.' },
  { id: 'completed', label: 'Tareas completadas', description: 'Últimas tareas terminadas.' },
];

/** Opciones de antelación de los recordatorios, en minutos. */
export const REMINDER_PRESETS: { label: string; offsetMin: number }[] = [
  { label: 'En el momento', offsetMin: 0 },
  { label: '15 minutos antes', offsetMin: 15 },
  { label: '1 hora antes', offsetMin: 60 },
  { label: '2 horas antes', offsetMin: 120 },
  { label: '1 día antes', offsetMin: 1440 },
  { label: '3 días antes', offsetMin: 4320 },
  { label: '1 semana antes', offsetMin: 10080 },
];

export function reminderLabel(r: Pick<Reminder, 'offsetMin' | 'at'>): string {
  if (r.at) {
    const [d, t] = r.at.split('T');
    const [y, m, day] = d.split('-');
    return `${day}/${m}/${y} a las ${t}`;
  }
  const preset = REMINDER_PRESETS.find((p) => p.offsetMin === r.offsetMin);
  if (preset) return preset.label;
  const min = r.offsetMin ?? 0;
  if (min % 1440 === 0) return `${min / 1440} días antes`;
  if (min % 60 === 0) return `${min / 60} horas antes`;
  return `${min} minutos antes`;
}

export function remindersFromOffsets(offsets: number[]): Reminder[] {
  return offsets.map((offsetMin) => ({ id: uid(), offsetMin, at: null }));
}

/* ───────────────────────────── Ajustes ───────────────────────────── */

export function defaultPlanner(): PlannerSettings {
  const weekday = { minutes: 120, start: '16:30', end: '21:30' };
  return {
    mode: 'auto',
    weekly: {
      1: { ...weekday },
      2: { ...weekday },
      3: { ...weekday },
      4: { ...weekday },
      5: { ...weekday },
      6: { minutes: 180, start: '10:00', end: '20:00' },
      7: { minutes: 0, start: '10:00', end: '20:00' },
    },
    overrides: {},
    restDates: [],
    maxDailyMin: 240,
    sessionMin: 50,
    breakMin: 10,
    paceFactor: 1,
    reviewRatio: 0.3,
    practiceRatio: 0.25,
    finalReviewMin: 60,
    mockExam: false,
    mockMin: 90,
    prioritizeHard: true,
    includeTasks: false,
  };
}

export function defaultNotifications(): NotificationSettings {
  return {
    enabled: false,
    exams: { enabled: true, offsets: [10080, 1440] },
    tasks: { enabled: true, offsets: [1440] },
    events: { enabled: true, offsets: [60] },
    sessions: { enabled: true, offsets: [0] },
    overdue: { enabled: true, time: '18:00' },
    dailyPlan: { enabled: true, time: '08:00' },
    allDayTime: '09:00',
  };
}

export function defaultSettings(): Settings {
  const now = Date.now();
  return {
    id: 'main',
    createdAt: now,
    updatedAt: now,
    userName: '',
    theme: 'system',
    accent: ACCENTS[0].value,
    activeCourseId: null,
    calendar: {
      defaultView: 'week',
      dayStartHour: 7,
      dayEndHour: 23,
      showWeekends: true,
      showWeekNumbers: false,
      hiddenTypes: [],
    },
    dashboard: { widgets: WIDGETS.map((w) => ({ id: w.id, visible: true })) },
    planner: defaultPlanner(),
    timer: {
      focusMin: 25,
      shortBreakMin: 5,
      longBreakMin: 15,
      longEvery: 4,
      autoStartBreaks: false,
      sound: true,
    },
    notifications: defaultNotifications(),
    onboarded: false,
  };
}

export function normalizeSettings(raw: Partial<Settings> | null | undefined): Settings {
  const d = defaultSettings();
  const r = raw ?? {};
  const planner = { ...d.planner, ...(r.planner ?? {}) };
  planner.weekly = { ...d.planner.weekly };
  for (const k of [1, 2, 3, 4, 5, 6, 7]) {
    planner.weekly[k] = { ...d.planner.weekly[k], ...(r.planner?.weekly?.[k] ?? {}) };
  }
  planner.overrides = { ...(r.planner?.overrides ?? {}) };
  planner.restDates = [...(r.planner?.restDates ?? [])];
  const dn = d.notifications;
  const rn = r.notifications ?? ({} as Partial<NotificationSettings>);
  const known = new Set(WIDGETS.map((w) => w.id));
  const widgets = (r.dashboard?.widgets ?? []).filter((w) => known.has(w.id));
  for (const w of d.dashboard.widgets) if (!widgets.some((x) => x.id === w.id)) widgets.push(w);
  return {
    ...d,
    ...r,
    id: 'main',
    calendar: { ...d.calendar, ...(r.calendar ?? {}) },
    dashboard: { widgets },
    planner,
    timer: { ...d.timer, ...(r.timer ?? {}) },
    notifications: {
      ...dn,
      ...rn,
      exams: { ...dn.exams, ...(rn.exams ?? {}) },
      tasks: { ...dn.tasks, ...(rn.tasks ?? {}) },
      events: { ...dn.events, ...(rn.events ?? {}) },
      sessions: { ...dn.sessions, ...(rn.sessions ?? {}) },
      overdue: { ...dn.overdue, ...(rn.overdue ?? {}) },
      dailyPlan: { ...dn.dailyPlan, ...(rn.dailyPlan ?? {}) },
    },
  };
}

/* ───────────────────────────── Curso ───────────────────────────── */

export function newPeriod(name: string, kind: Period['kind'] = 'regular', defaultWeight = 0): Period {
  return { id: uid(), name, kind, startDate: null, endDate: null, defaultWeight };
}

export function academicYearFor(today = todayISO()): { name: string; start: string; end: string } {
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7));
  const startYear = m >= 8 ? y : y - 1;
  return {
    name: `Curso ${startYear}/${String(startYear + 1).slice(2)}`,
    start: `${startYear}-09-01`,
    end: `${startYear + 1}-06-30`,
  };
}

export function newCourse(partial: Partial<Course> = {}): Course {
  const now = Date.now();
  const year = academicYearFor();
  return {
    id: uid(),
    createdAt: now,
    updatedAt: now,
    name: year.name,
    startDate: year.start,
    endDate: year.end,
    scaleMax: 10,
    passMark: 5,
    rounding: { mode: 'none', decimals: 2, roundPeriods: false },
    periods: [
      newPeriod('1.ª evaluación', 'regular', 33.33),
      newPeriod('2.ª evaluación', 'regular', 33.33),
      newPeriod('3.ª evaluación', 'regular', 33.34),
      newPeriod('Evaluación final', 'final', 0),
    ],
    ...partial,
  };
}

export function normalizeCourse(raw: Partial<Course>): Course {
  const d = newCourse();
  return {
    ...d,
    ...raw,
    rounding: { ...d.rounding, ...(raw.rounding ?? {}) },
    periods: (raw.periods ?? d.periods).map((p) => ({ ...newPeriod(''), ...p })),
  };
}

/* ───────────────────────────── Asignaturas ───────────────────────────── */

export function newCategory(name: string, weight: number): GradeCategory {
  return { id: uid(), name, weight, itemWeighting: 'equal', minGrade: null, minScope: 'average' };
}

export function defaultCategories(): GradeCategory[] {
  return [newCategory('Exámenes', 70), newCategory('Trabajos', 20), newCategory('Actividades', 10)];
}

export function defaultPeriodConfig(weight: number): PeriodConfig {
  return { weight, categories: defaultCategories() };
}

export function defaultGrading(course: Course | null): GradingConfig {
  const periods: Record<ID, PeriodConfig> = {};
  for (const p of course?.periods ?? []) periods[p.id] = defaultPeriodConfig(p.defaultWeight);
  return {
    periods,
    finalMode: 'weighted',
    finalPeriodRule: 'replace_if_higher',
    minPeriodGrade: null,
    failCap: null,
    recovery: { mode: 'best', cap: null },
  };
}

export function newTopic(name: string): Topic {
  return { id: uid(), name, status: 'not_started', estMin: null, notes: '' };
}

export function newSubject(course: Course | null, partial: Partial<Subject> = {}): Subject {
  const now = Date.now();
  return {
    id: uid(),
    createdAt: now,
    updatedAt: now,
    courseId: course?.id ?? '',
    name: '',
    color: SUBJECT_COLORS[0],
    icon: 'BookOpen',
    teacher: '',
    difficulty: 3,
    targetGrade: null,
    credits: null,
    topics: [],
    schedule: [],
    defaultTopicMin: 90,
    grading: defaultGrading(course),
    notes: '',
    archived: false,
    order: now,
    ...partial,
  };
}

export function normalizeSubject(raw: Partial<Subject>): Subject {
  const d = newSubject(null);
  const g = raw.grading ?? ({} as Partial<GradingConfig>);
  const periods: Record<ID, PeriodConfig> = {};
  for (const [pid, cfg] of Object.entries(g.periods ?? {})) {
    periods[pid] = {
      weight: Number(cfg?.weight) || 0,
      categories: (cfg?.categories ?? []).map((c) => ({ ...newCategory('', 0), ...c })),
    };
  }
  return {
    ...d,
    ...raw,
    topics: (raw.topics ?? []).map((t) => ({ ...newTopic(''), ...t })),
    schedule: (raw.schedule ?? []).map((s) => ({ ...s, room: s.room ?? '' })),
    grading: {
      ...d.grading,
      ...g,
      periods,
      recovery: { ...d.grading.recovery, ...(g.recovery ?? {}) },
    },
  };
}

/* ───────────────────────────── Tareas y calendario ───────────────────────────── */

export function newTask(partial: Partial<Task> = {}): Task {
  const now = Date.now();
  return {
    id: uid(),
    createdAt: now,
    updatedAt: now,
    title: '',
    description: '',
    kind: 'task',
    subjectId: null,
    startDate: null,
    dueDate: null,
    dueTime: null,
    durationMin: null,
    priority: 'medium',
    status: 'pending',
    subtasks: [],
    reminders: [],
    links: [],
    attachments: [],
    recurrence: null,
    order: now,
    completedAt: null,
    ...partial,
  };
}

export function newEvent(partial: Partial<CalEvent> = {}): CalEvent {
  const now = Date.now();
  return {
    id: uid(),
    createdAt: now,
    updatedAt: now,
    title: '',
    type: 'event',
    subjectId: null,
    date: todayISO(),
    allDay: true,
    startTime: null,
    endTime: null,
    location: '',
    notes: '',
    color: null,
    recurrence: null,
    exceptions: [],
    reminders: [],
    ...partial,
  };
}

export function newExam(partial: Partial<Exam> = {}): Exam {
  const now = Date.now();
  return {
    id: uid(),
    createdAt: now,
    updatedAt: now,
    title: '',
    subjectId: null,
    date: todayISO(),
    time: null,
    durationMin: null,
    location: '',
    notes: '',
    topicIds: [],
    targetGrade: null,
    planEnabled: true,
    reminders: [],
    ...partial,
  };
}

export function newSession(partial: Partial<StudySession> = {}): StudySession {
  const now = Date.now();
  return {
    id: uid(),
    createdAt: now,
    updatedAt: now,
    title: '',
    date: todayISO(),
    startTime: null,
    durationMin: 50,
    kind: 'study',
    subjectId: null,
    examId: null,
    topicId: null,
    taskId: null,
    status: 'planned',
    doneMin: 0,
    auto: false,
    locked: true,
    notes: '',
    ...partial,
  };
}

export function newLog(partial: Partial<StudyLog> = {}): StudyLog {
  const now = Date.now();
  return {
    id: uid(),
    createdAt: now,
    updatedAt: now,
    subjectId: null,
    topicId: null,
    sessionId: null,
    date: todayISO(),
    startedAt: now,
    minutes: 0,
    source: 'manual',
    ...partial,
  };
}

export function newGrade(partial: Partial<GradeItem> = {}): GradeItem {
  const now = Date.now();
  return {
    id: uid(),
    createdAt: now,
    updatedAt: now,
    subjectId: '',
    periodId: '',
    categoryId: null,
    name: '',
    date: null,
    score: null,
    maxScore: 10,
    weight: null,
    notes: '',
    examId: null,
    recovery: null,
    ...partial,
  };
}

/** Rellena los campos que falten en un registro leído del almacenamiento. */
export function normalizeRecord<C extends Collection>(collection: C, raw: unknown): CollectionMap[C] | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || r.id === '') return null;
  let out: unknown;
  switch (collection) {
    case 'courses':
      out = normalizeCourse(r as Partial<Course>);
      break;
    case 'subjects':
      out = normalizeSubject(r as Partial<Subject>);
      break;
    case 'tasks':
      out = { ...newTask(), ...r };
      break;
    case 'events':
      out = { ...newEvent(), ...r };
      break;
    case 'exams':
      out = { ...newExam(), ...r };
      break;
    case 'sessions':
      out = { ...newSession(), ...r };
      break;
    case 'logs':
      out = { ...newLog(), ...r };
      break;
    case 'grades':
      out = { ...newGrade(), ...r };
      break;
    case 'settings':
      out = normalizeSettings(r as Partial<Settings>);
      break;
    default:
      return null;
  }
  return out as CollectionMap[C];
}
