/**
 * Modelo de datos de Aula.
 *
 * Todas las entidades se guardan en IndexedDB (ver src/db/db.ts) como registros
 * independientes con `id` y `updatedAt`, lo que permite sincronizarlas entre
 * dispositivos registro a registro ("gana la última modificación").
 */

export type ID = string;
/** Fecha local en formato `YYYY-MM-DD`. */
export type ISODate = string;
/** Hora local en formato `HH:mm` (24 h). */
export type HHMM = string;

export interface BaseRecord {
  id: ID;
  createdAt: number;
  updatedAt: number;
}

/* ───────────────────────────── Comunes ───────────────────────────── */

/**
 * Recordatorio. O bien relativo (`offsetMin` minutos antes de la fecha/hora del
 * elemento) o bien absoluto (`at`, fecha y hora local `YYYY-MM-DDTHH:mm`).
 */
export interface Reminder {
  id: ID;
  offsetMin: number | null;
  at: string | null;
}

/** Regla de repetición. Los días de la semana usan ISO: 1 = lunes … 7 = domingo. */
export interface Recurrence {
  freq: 'daily' | 'weekly' | 'monthly' | 'yearly';
  interval: number;
  weekdays: number[];
  until: ISODate | null;
}

/* ───────────────────────────── Tareas ───────────────────────────── */

export type Priority = 'low' | 'medium' | 'high' | 'urgent';
export type TaskStatus = 'pending' | 'in_progress' | 'done';
export type TaskKind = 'task' | 'assignment' | 'delivery';

export interface Subtask {
  id: ID;
  title: string;
  done: boolean;
}

export interface LinkRef {
  id: ID;
  label: string;
  url: string;
}

/** Archivo adjunto. El contenido (Blob) vive en el almacén `files` de IndexedDB. */
export interface Attachment {
  id: ID;
  name: string;
  mime: string;
  size: number;
}

export interface Task extends BaseRecord {
  title: string;
  description: string;
  kind: TaskKind;
  subjectId: ID | null;
  startDate: ISODate | null;
  dueDate: ISODate | null;
  dueTime: HHMM | null;
  durationMin: number | null;
  priority: Priority;
  status: TaskStatus;
  subtasks: Subtask[];
  reminders: Reminder[];
  links: LinkRef[];
  attachments: Attachment[];
  recurrence: Recurrence | null;
  /** Posición en la ordenación manual (menor = más arriba). */
  order: number;
  completedAt: number | null;
}

/* ───────────────────────────── Calendario ───────────────────────────── */

export type EventType = 'class' | 'personal' | 'event' | 'other';

export interface CalEvent extends BaseRecord {
  title: string;
  type: EventType;
  subjectId: ID | null;
  date: ISODate;
  allDay: boolean;
  startTime: HHMM | null;
  endTime: HHMM | null;
  location: string;
  notes: string;
  /** Color propio (hex). Si es null se usa el de la asignatura o el del tipo. */
  color: string | null;
  recurrence: Recurrence | null;
  /** Fechas excluidas de una serie repetida. */
  exceptions: ISODate[];
  reminders: Reminder[];
}

export interface Exam extends BaseRecord {
  title: string;
  subjectId: ID | null;
  date: ISODate;
  time: HHMM | null;
  durationMin: number | null;
  location: string;
  notes: string;
  /** Temas del temario de la asignatura que entran en el examen. */
  topicIds: ID[];
  /** Nota objetivo (en la escala del curso). Si es null se usa la de la asignatura. */
  targetGrade: number | null;
  /** Si es false, el planificador automático ignora este examen. */
  planEnabled: boolean;
  reminders: Reminder[];
}

/* ───────────────────────────── Estudio ───────────────────────────── */

export type SessionKind = 'study' | 'review' | 'practice' | 'mock' | 'final_review' | 'task' | 'free';
export type SessionStatus = 'planned' | 'done' | 'skipped';

/** Sesión de estudio planificada (por el planificador automático o a mano). */
export interface StudySession extends BaseRecord {
  title: string;
  date: ISODate;
  startTime: HHMM | null;
  durationMin: number;
  kind: SessionKind;
  subjectId: ID | null;
  examId: ID | null;
  topicId: ID | null;
  taskId: ID | null;
  status: SessionStatus;
  /** Minutos realmente completados (permite conservar el progreso parcial). */
  doneMin: number;
  /** Generada por el planificador automático. */
  auto: boolean;
  /** Fijada por el usuario: el planificador no la mueve ni la borra. */
  locked: boolean;
  notes: string;
}

/** Tiempo real de estudio (temporizador, registro manual o sesión completada). */
export interface StudyLog extends BaseRecord {
  subjectId: ID | null;
  topicId: ID | null;
  sessionId: ID | null;
  date: ISODate;
  startedAt: number;
  minutes: number;
  source: 'timer' | 'manual' | 'session';
}

/* ───────────────────────────── Asignaturas ───────────────────────────── */

export type TopicStatus = 'not_started' | 'in_progress' | 'studied' | 'needs_review' | 'mastered';

export interface Topic {
  id: ID;
  name: string;
  status: TopicStatus;
  /** Minutos estimados para estudiarlo. Si es null se usa `defaultTopicMin` de la asignatura. */
  estMin: number | null;
  notes: string;
}

export interface ScheduleSlot {
  id: ID;
  /** 1 = lunes … 7 = domingo. */
  weekday: number;
  start: HHMM;
  end: HHMM;
  room: string;
}

export interface GradeCategory {
  id: ID;
  name: string;
  /** Porcentaje de la categoría dentro de la evaluación. */
  weight: number;
  /**
   * `equal`: todas las notas de la categoría valen lo mismo.
   * `custom`: cada nota tiene su propio porcentaje DENTRO de la categoría
   * (se normaliza, así que nunca se cuenta dos veces el peso de la categoría).
   */
  itemWeighting: 'equal' | 'custom';
  /** Nota mínima exigida en la categoría para hacer media (null = sin mínimo). */
  minGrade: number | null;
  /** El mínimo se exige a la media de la categoría o a cada nota por separado. */
  minScope: 'average' | 'each';
}

export interface PeriodConfig {
  /** Porcentaje de la evaluación en la nota final del curso. */
  weight: number;
  categories: GradeCategory[];
}

export type FinalMode = 'weighted' | 'continuous_last' | 'continuous_recover';
export type FinalPeriodRule = 'weighted' | 'replace_if_higher' | 'replace';
export type RecoveryMode = 'replace' | 'best' | 'average';

export interface GradingConfig {
  /** Criterios por evaluación (clave = id de la evaluación del curso). */
  periods: Record<ID, PeriodConfig>;
  /**
   * `weighted`: media ponderada de las evaluaciones.
   * `continuous_last`: evaluación continua, la última evaluación calificada es la nota final.
   * `continuous_recover`: evaluación continua, aprobar una evaluación recupera las anteriores suspensas.
   */
  finalMode: FinalMode;
  /** Qué hace la «Evaluación final» respecto a la media de las evaluaciones normales. */
  finalPeriodRule: FinalPeriodRule;
  /** Nota mínima en cada evaluación para poder hacer media en el curso. */
  minPeriodGrade: number | null;
  /** Nota máxima que se obtiene cuando no se alcanza algún mínimo obligatorio. */
  failCap: number | null;
  recovery: {
    mode: RecoveryMode;
    /** Nota máxima que puede valer una recuperación (null = sin límite). */
    cap: number | null;
  };
}

export interface Subject extends BaseRecord {
  courseId: ID;
  name: string;
  color: string;
  icon: string;
  teacher: string;
  /** 1 (fácil) … 5 (muy difícil). */
  difficulty: number;
  targetGrade: number | null;
  /** Créditos (para ponderar la media global en la universidad). */
  credits: number | null;
  topics: Topic[];
  schedule: ScheduleSlot[];
  /** Minutos por tema cuando el tema no tiene estimación propia. */
  defaultTopicMin: number;
  grading: GradingConfig;
  notes: string;
  archived: boolean;
  order: number;
}

/* ───────────────────────────── Curso y notas ───────────────────────────── */

export interface Period {
  id: ID;
  name: string;
  kind: 'regular' | 'final';
  startDate: ISODate | null;
  endDate: ISODate | null;
  /** Peso por defecto para las asignaturas nuevas. */
  defaultWeight: number;
}

export type RoundingMode = 'none' | 'half_up' | 'half_even' | 'floor' | 'ceil';

export interface RoundingConfig {
  mode: RoundingMode;
  decimals: 0 | 1 | 2;
  /** Si es true, las notas de evaluación se redondean antes de calcular la nota final. */
  roundPeriods: boolean;
}

export interface Course extends BaseRecord {
  name: string;
  startDate: ISODate;
  endDate: ISODate;
  /** Nota máxima de la escala (10, 20, 100, 4…). */
  scaleMax: number;
  passMark: number;
  rounding: RoundingConfig;
  periods: Period[];
}

export interface GradeItem extends BaseRecord {
  subjectId: ID;
  periodId: ID;
  /** null únicamente en recuperaciones de una evaluación completa. */
  categoryId: ID | null;
  name: string;
  date: ISODate | null;
  /** null = pendiente de calificar (NO cuenta como cero). */
  score: number | null;
  maxScore: number;
  /** Porcentaje dentro de su categoría (solo si la categoría usa pesos individuales). */
  weight: number | null;
  notes: string;
  /** Examen del calendario vinculado (su fecha se mantiene sincronizada). */
  examId: ID | null;
  /** Si es una recuperación: de una nota concreta o de toda la evaluación. */
  recovery: { target: 'item' | 'period'; itemId: ID | null } | null;
}

/* ───────────────────────────── Ajustes ───────────────────────────── */

export type ThemeMode = 'light' | 'dark' | 'system';
export type CalendarView = 'day' | 'week' | 'month' | 'year' | 'agenda';

export type WidgetId =
  | 'summary'
  | 'today'
  | 'overdue'
  | 'exams'
  | 'plan'
  | 'progress'
  | 'average'
  | 'quick'
  | 'completed';

export interface DayAvailability {
  /** Minutos netos de estudio disponibles ese día de la semana. */
  minutes: number;
  /** Franja en la que se colocan las sesiones. */
  start: HHMM;
  end: HHMM;
}

export interface PlannerSettings {
  mode: 'auto' | 'manual';
  /** Disponibilidad por día de la semana (clave 1 = lunes … 7 = domingo). */
  weekly: Record<number, DayAvailability>;
  /** Disponibilidad concreta para una fecha (sustituye a la semanal). */
  overrides: Record<ISODate, number>;
  /** Fechas concretas de descanso. */
  restDates: ISODate[];
  maxDailyMin: number;
  sessionMin: number;
  breakMin: number;
  /** Multiplicador del tiempo por tema: >1 = voy más lento, <1 = voy más rápido. */
  paceFactor: number;
  /** Tiempo de repaso por tema, como fracción del tiempo de estudio. */
  reviewRatio: number;
  /** Tiempo de ejercicios, como fracción del tiempo total de estudio. */
  practiceRatio: number;
  /** Minutos del repaso general justo antes del examen. */
  finalReviewMin: number;
  mockExam: boolean;
  mockMin: number;
  prioritizeHard: boolean;
  /** Incluir en el plan las tareas con duración estimada y fecha límite. */
  includeTasks: boolean;
}

export interface TimerSettings {
  focusMin: number;
  shortBreakMin: number;
  longBreakMin: number;
  longEvery: number;
  autoStartBreaks: boolean;
  sound: boolean;
}

export interface NotificationRule {
  enabled: boolean;
  /** Minutos de antelación por defecto para los elementos nuevos. */
  offsets: number[];
}

export interface NotificationSettings {
  enabled: boolean;
  exams: NotificationRule;
  tasks: NotificationRule;
  events: NotificationRule;
  /** Inicio de sesiones de estudio y repasos. */
  sessions: NotificationRule;
  overdue: { enabled: boolean; time: HHMM };
  dailyPlan: { enabled: boolean; time: HHMM };
  /** Hora de referencia para elementos sin hora concreta. */
  allDayTime: HHMM;
}

export interface CalendarSettings {
  defaultView: CalendarView;
  dayStartHour: number;
  dayEndHour: number;
  showWeekends: boolean;
  showWeekNumbers: boolean;
  /** Tipos de entrada ocultos en el calendario. */
  hiddenTypes: string[];
}

export interface Settings extends BaseRecord {
  id: 'main';
  userName: string;
  theme: ThemeMode;
  accent: string;
  activeCourseId: ID | null;
  calendar: CalendarSettings;
  dashboard: { widgets: { id: WidgetId; visible: boolean }[] };
  planner: PlannerSettings;
  timer: TimerSettings;
  notifications: NotificationSettings;
  /** Se pone a true cuando el usuario cierra la bienvenida. */
  onboarded: boolean;
}

/* ───────────────────────────── Colecciones ───────────────────────────── */

export interface CollectionMap {
  courses: Course;
  subjects: Subject;
  tasks: Task;
  events: CalEvent;
  exams: Exam;
  sessions: StudySession;
  logs: StudyLog;
  grades: GradeItem;
  settings: Settings;
}

export type Collection = keyof CollectionMap;

export const COLLECTIONS: Collection[] = [
  'courses',
  'subjects',
  'tasks',
  'events',
  'exams',
  'sessions',
  'logs',
  'grades',
  'settings',
];

export interface AppData {
  courses: Course[];
  subjects: Subject[];
  tasks: Task[];
  events: CalEvent[];
  exams: Exam[];
  sessions: StudySession[];
  logs: StudyLog[];
  grades: GradeItem[];
  settings: Settings;
}
