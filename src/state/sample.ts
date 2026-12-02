/**
 * Datos de ejemplo opcionales. Sirven para probar la app con contenido real;
 * todos los registros llevan el prefijo `sample-` en su id, así que se pueden
 * eliminar de una vez sin tocar nada de lo que haya creado el usuario.
 *
 * Las fechas se calculan respecto al día en que se cargan.
 */
import { addDaysISO, isoWeekday, todayISO, weekStartISO } from '@/lib/dates';
import { generatePlan } from '@/lib/planner';
import type {
  Course,
  GradeCategory,
  GradingConfig,
  ID,
  ISODate,
  PeriodConfig,
  ScheduleSlot,
  Subject,
  Topic,
  TopicStatus,
} from '@/types';
import { replaceAutoSessions } from './actions';
import { defaultGrading, newEvent, newExam, newGrade, newLog, newSession, newSubject, newTask } from './defaults';
import { commit, getData, type Op } from './store';

export const SAMPLE_PREFIX = 'sample-';

const isSample = (id: string | null | undefined): boolean => !!id && id.startsWith(SAMPLE_PREFIX);

/** ¿Hay datos de ejemplo cargados? */
export function hasSampleData(): boolean {
  const d = getData();
  return (
    d.subjects.some((s) => isSample(s.id)) ||
    d.tasks.some((t) => isSample(t.id)) ||
    d.exams.some((e) => isSample(e.id)) ||
    d.events.some((e) => isSample(e.id))
  );
}

/* ───────────── utilidades de construcción ───────────── */

function topics(sid: string, list: [name: string, status: TopicStatus, estMin?: number][]): Topic[] {
  return list.map(([name, status, estMin], i) => ({
    id: `${sid}-t${i + 1}`,
    name,
    status,
    estMin: estMin ?? null,
    notes: '',
  }));
}

function schedule(sid: string, slots: [weekday: number, start: string, end: string][], room: string): ScheduleSlot[] {
  return slots.map(([weekday, start, end], i) => ({ id: `${sid}-h${i + 1}`, weekday, start, end, room }));
}

type CatDef = [name: string, weight: number, itemWeighting?: GradeCategory['itemWeighting']];

/** Mismos criterios en todas las evaluaciones normales; la final, un único examen. */
function grading(course: Course, sid: string, cats: CatDef[], extra: Partial<GradingConfig> = {}): GradingConfig {
  const base = defaultGrading(course);
  const periods: Record<ID, PeriodConfig> = {};
  course.periods.forEach((p, pi) => {
    const defs: CatDef[] = p.kind === 'final' ? [['Examen final', 100]] : cats;
    periods[p.id] = {
      weight: base.periods[p.id]?.weight ?? p.defaultWeight,
      categories: defs.map(([name, weight, itemWeighting], ci) => ({
        id: `${sid}-p${pi + 1}-c${ci + 1}`,
        name,
        weight,
        itemWeighting: itemWeighting ?? 'equal',
        minGrade: null,
        minScope: 'average',
      })),
    };
  });
  return { ...base, ...extra, periods };
}

/* ───────────── carga ───────────── */

/**
 * Añade al curso activo cinco asignaturas con temario, horario, notas,
 * exámenes, tareas, eventos y tiempo de estudio, y genera el plan de estudio.
 * Devuelve false si no hay curso activo.
 */
export function loadSampleData(): boolean {
  if (hasSampleData()) removeSampleData();
  const data = getData();
  const course = data.courses.find((c) => c.id === data.settings.activeCourseId) ?? data.courses[0];
  if (!course) return false;

  const today = todayISO();
  const day = (n: number): ISODate => addDaysISO(today, n);
  const regular = course.periods.filter((p) => p.kind === 'regular');
  const p1 = regular[0] ?? course.periods[0];
  const p2 = regular[1] ?? null;
  if (!p1) return false;
  const pi = (id: ID) => course.periods.findIndex((p) => p.id === id) + 1;
  const cat = (sid: string, periodId: ID, n: number) => `${sid}-p${pi(periodId)}-c${n}`;
  const scale = course.scaleMax / 10;
  const ops: Op[] = [];
  let order = Date.now();

  /* Asignaturas */
  const MAT = 'sample-mat';
  const QUI = 'sample-qui';
  const LEN = 'sample-len';
  const HIS = 'sample-his';
  const ING = 'sample-ing';

  const subjects: Subject[] = [
    newSubject(course, {
      id: MAT,
      name: 'Matemáticas II',
      color: '#3b82f6',
      icon: 'Sigma',
      teacher: 'Carmen Ruiz',
      difficulty: 4,
      targetGrade: 8 * scale,
      defaultTopicMin: 90,
      topics: topics(MAT, [
        ['Matrices', 'mastered'],
        ['Determinantes', 'mastered'],
        ['Sistemas de ecuaciones', 'studied'],
        ['Vectores en el espacio', 'needs_review'],
        ['Rectas y planos', 'in_progress', 120],
        ['Límites y continuidad', 'not_started'],
        ['Derivadas y aplicaciones', 'not_started', 120],
        ['Integrales', 'not_started', 150],
      ]),
      schedule: schedule(MAT, [[1, '08:30', '09:25'], [3, '10:20', '11:15'], [4, '09:25', '10:20'], [5, '08:30', '09:25']], 'Aula 2.4'),
      grading: grading(course, MAT, [['Exámenes parciales', 30], ['Examen global', 50], ['Actividades', 20]]),
    }),
    newSubject(course, {
      id: QUI,
      name: 'Química',
      color: '#2f9e6b',
      icon: 'FlaskConical',
      teacher: 'Javier Molina',
      difficulty: 5,
      targetGrade: 7 * scale,
      defaultTopicMin: 100,
      topics: topics(QUI, [
        ['Estructura atómica', 'studied'],
        ['Enlace químico', 'studied'],
        ['Termoquímica', 'in_progress'],
        ['Cinética química', 'not_started'],
        ['Equilibrio químico', 'not_started', 130],
        ['Reacciones ácido-base', 'not_started'],
      ]),
      schedule: schedule(QUI, [[1, '10:20', '11:15'], [2, '08:30', '09:25'], [4, '11:45', '12:40']], 'Laboratorio 1'),
      grading: grading(course, QUI, [['Exámenes', 70], ['Prácticas de laboratorio', 20], ['Actividades', 10]], {
        recovery: { mode: 'best', cap: null },
      }),
    }),
    newSubject(course, {
      id: LEN,
      name: 'Lengua Castellana y Literatura',
      color: '#e8590c',
      icon: 'PenTool',
      teacher: 'Marta Soler',
      difficulty: 3,
      targetGrade: 7 * scale,
      defaultTopicMin: 70,
      topics: topics(LEN, [
        ['El texto y sus propiedades', 'mastered'],
        ['Sintaxis de la oración compuesta', 'studied'],
        ['El Modernismo y la Generación del 98', 'studied'],
        ['La Generación del 27', 'in_progress'],
        ['El teatro anterior a 1936', 'not_started'],
      ]),
      schedule: schedule(LEN, [[2, '09:25', '10:20'], [3, '08:30', '09:25'], [5, '11:45', '12:40']], 'Aula 2.4'),
      grading: grading(course, LEN, [['Exámenes', 60], ['Comentarios de texto', 25], ['Lecturas', 15]]),
    }),
    newSubject(course, {
      id: HIS,
      name: 'Historia de España',
      color: '#8e4ec6',
      icon: 'Landmark',
      teacher: 'Andrés Vidal',
      difficulty: 3,
      targetGrade: 7.5 * scale,
      defaultTopicMin: 80,
      topics: topics(HIS, [
        ['La crisis del Antiguo Régimen', 'mastered'],
        ['La construcción del Estado liberal', 'studied'],
        ['La Restauración', 'in_progress'],
        ['La Segunda República', 'not_started'],
        ['La Guerra Civil', 'not_started', 100],
      ]),
      schedule: schedule(HIS, [[1, '11:45', '12:40'], [3, '12:40', '13:35'], [5, '09:25', '10:20']], 'Aula 2.4'),
      grading: grading(course, HIS, [['Exámenes', 80], ['Trabajos', 20]]),
    }),
    newSubject(course, {
      id: ING,
      name: 'Inglés',
      color: '#d6409f',
      icon: 'Languages',
      teacher: 'Sarah Collins',
      difficulty: 2,
      targetGrade: 8.5 * scale,
      defaultTopicMin: 50,
      topics: topics(ING, [
        ['Unit 4 · Conditionals', 'studied'],
        ['Unit 5 · Reported speech', 'in_progress'],
        ['Unit 6 · Passive voice', 'not_started'],
      ]),
      schedule: schedule(ING, [[2, '11:45', '12:40'], [4, '08:30', '09:25'], [5, '10:20', '11:15']], 'Aula de idiomas'),
      grading: grading(course, ING, [['Exámenes', 50], ['Speaking', 20], ['Writing', 20], ['Listening', 10]]),
    }),
  ];
  subjects.forEach((s, i) => ops.push({ c: 'subjects', put: { ...s, order: order + i } }));

  /* Exámenes */
  const exams = [
    newExam({
      id: 'sample-exam-qui',
      title: 'Examen de Química · Temas 3 a 5',
      subjectId: QUI,
      date: day(9),
      time: '10:20',
      durationMin: 55,
      location: 'Laboratorio 1',
      topicIds: [`${QUI}-t3`, `${QUI}-t4`, `${QUI}-t5`],
      reminders: [
        { id: 'sample-r1', offsetMin: 4320, at: null },
        { id: 'sample-r2', offsetMin: 1440, at: null },
      ],
    }),
    newExam({
      id: 'sample-exam-mat',
      title: 'Parcial de Análisis',
      subjectId: MAT,
      date: day(15),
      time: '08:30',
      durationMin: 55,
      location: 'Aula 2.4',
      topicIds: [`${MAT}-t6`, `${MAT}-t7`],
      reminders: [
        { id: 'sample-r3', offsetMin: 10080, at: null },
        { id: 'sample-r4', offsetMin: 1440, at: null },
      ],
    }),
    newExam({
      id: 'sample-exam-his',
      title: 'Examen de Historia · Siglo XX',
      subjectId: HIS,
      date: day(22),
      time: '11:45',
      durationMin: 90,
      location: 'Aula 2.4',
      topicIds: [`${HIS}-t3`, `${HIS}-t4`, `${HIS}-t5`],
      reminders: [{ id: 'sample-r5', offsetMin: 1440, at: null }],
    }),
    newExam({
      id: 'sample-exam-ing',
      title: 'Test Unit 5',
      subjectId: ING,
      date: day(6),
      time: '08:30',
      durationMin: 50,
      location: 'Aula de idiomas',
      topicIds: [`${ING}-t2`],
      reminders: [{ id: 'sample-r6', offsetMin: 1440, at: null }],
    }),
  ];
  for (const e of exams) ops.push({ c: 'exams', put: e });

  /* Notas */
  let gi = 0;
  const grade = (
    subjectId: string,
    periodId: ID,
    catN: number,
    name: string,
    score: number | null,
    dayOffset: number,
    extra: Partial<ReturnType<typeof newGrade>> = {},
  ) => {
    gi += 1;
    ops.push({
      c: 'grades',
      put: newGrade({
        id: `sample-grade-${gi}`,
        subjectId,
        periodId,
        categoryId: cat(subjectId, periodId, catN),
        name,
        date: day(dayOffset),
        score: score === null ? null : score * scale,
        maxScore: course.scaleMax,
        ...extra,
      }),
    });
    return `sample-grade-${gi}`;
  };

  // Matemáticas, 1.ª evaluación: parciales 30 % (7 y 9 → 8), global 50 % (8), actividades 20 % (9) = 8,20
  grade(MAT, p1.id, 1, 'Parcial 1 · Matrices', 7, -75);
  grade(MAT, p1.id, 1, 'Parcial 2 · Sistemas', 9, -52);
  grade(MAT, p1.id, 2, 'Examen global', 8, -34);
  grade(MAT, p1.id, 3, 'Actividades y ejercicios', 9, -36);
  // Química: un suspenso con recuperación (se queda con la mejor nota).
  const quiFail = grade(QUI, p1.id, 1, 'Examen · Temas 1 y 2', 4.5, -48);
  grade(QUI, p1.id, 1, 'Recuperación · Temas 1 y 2', 6, -30, {
    categoryId: cat(QUI, p1.id, 1),
    recovery: { target: 'item', itemId: quiFail },
  });
  grade(QUI, p1.id, 2, 'Práctica · Valoración ácido-base', 8, -55);
  grade(QUI, p1.id, 3, 'Ejercicios de formulación', 7, -60);
  grade(LEN, p1.id, 1, 'Examen · Sintaxis y literatura', 6.8, -40);
  grade(LEN, p1.id, 2, 'Comentario · «Campos de Castilla»', 7.5, -58);
  grade(LEN, p1.id, 3, 'Lectura · «San Manuel Bueno, mártir»', 8, -45);
  grade(HIS, p1.id, 1, 'Examen · Siglo XIX', 7.2, -38);
  grade(HIS, p1.id, 2, 'Trabajo · Las desamortizaciones', 9, -50);
  grade(ING, p1.id, 1, 'Exam Units 1-3', 8.5, -42);
  grade(ING, p1.id, 2, 'Speaking · Presentation', 9, -47);
  grade(ING, p1.id, 3, 'Writing · Formal letter', 7.5, -56);
  grade(ING, p1.id, 4, 'Listening test', 8, -44);

  if (p2) {
    // 2.ª evaluación en curso: algunas notas puestas y otras pendientes (no cuentan como cero).
    grade(MAT, p2.id, 1, 'Parcial de Geometría', 6.5, -12);
    grade(MAT, p2.id, 1, 'Parcial de Análisis', null, 15, { examId: 'sample-exam-mat' });
    grade(MAT, p2.id, 2, 'Examen global', null, 40);
    grade(MAT, p2.id, 3, 'Actividades y ejercicios', 8, -6);
    grade(QUI, p2.id, 1, 'Examen de Química · Temas 3 a 5', null, 9, { examId: 'sample-exam-qui' });
    grade(QUI, p2.id, 2, 'Práctica · Calor de reacción', 7.5, -9);
    grade(LEN, p2.id, 2, 'Comentario · «La casa de Bernarda Alba»', null, 3);
    grade(LEN, p2.id, 3, 'Lectura · «Luces de bohemia»', 7, -15);
    grade(HIS, p2.id, 1, 'Examen de Historia · Siglo XX', null, 22, { examId: 'sample-exam-his' });
    grade(ING, p2.id, 1, 'Test Unit 5', null, 6, { examId: 'sample-exam-ing' });
    grade(ING, p2.id, 2, 'Speaking · Debate', 8.5, -8);
  }

  /* Tareas */
  const sub = (taskId: string, list: [title: string, done: boolean][]) =>
    list.map(([title, done], i) => ({ id: `${taskId}-s${i + 1}`, title, done }));
  const tasks = [
    newTask({
      id: 'sample-task-qui',
      title: 'Preparar examen de Química',
      description: 'Temas 3 a 5. Llevar la calculadora y la tabla periódica.',
      subjectId: QUI,
      startDate: day(-2),
      dueDate: day(8),
      durationMin: 240,
      priority: 'high',
      status: 'in_progress',
      subtasks: sub('sample-task-qui', [
        ['Hacer el resumen de termoquímica', true],
        ['Ejercicios de entalpía y ley de Hess', true],
        ['Repasar cinética química', false],
        ['Problemas de equilibrio', false],
        ['Hacer un simulacro de examen', false],
      ]),
      reminders: [{ id: 'sample-r7', offsetMin: 1440, at: null }],
    }),
    newTask({
      id: 'sample-task-len',
      title: 'Comentario de texto: «La casa de Bernarda Alba»',
      description: 'Entre 400 y 500 palabras. Se entrega por la plataforma del centro.',
      kind: 'delivery',
      subjectId: LEN,
      dueDate: day(3),
      dueTime: '23:59',
      durationMin: 120,
      priority: 'high',
      subtasks: sub('sample-task-len', [
        ['Leer el fragmento y subrayar', true],
        ['Esquema: tema, estructura y recursos', false],
        ['Redactar y revisar la ortografía', false],
      ]),
      links: [{ id: 'sample-l1', label: 'Diccionario de la RAE', url: 'https://dle.rae.es/' }],
      reminders: [
        { id: 'sample-r8', offsetMin: 1440, at: null },
        { id: 'sample-r9', offsetMin: 120, at: null },
      ],
    }),
    newTask({
      id: 'sample-task-mat',
      title: 'Ejercicios de rectas y planos (pág. 142)',
      subjectId: MAT,
      dueDate: day(1),
      durationMin: 60,
      priority: 'medium',
    }),
    newTask({
      id: 'sample-task-hoy',
      title: 'Entregar la autorización de la excursión',
      dueDate: today,
      priority: 'urgent',
    }),
    newTask({
      id: 'sample-task-ing',
      title: 'Writing: opinion essay',
      description: '«Social media does more harm than good». 180-200 words.',
      kind: 'assignment',
      subjectId: ING,
      dueDate: day(5),
      durationMin: 90,
      priority: 'medium',
    }),
    newTask({
      id: 'sample-task-voc',
      title: 'Repasar el vocabulario de la semana',
      subjectId: ING,
      dueDate: addDaysISO(weekStartISO(today), isoWeekday(today) <= 6 ? 6 : 13),
      durationMin: 20,
      priority: 'low',
      recurrence: { freq: 'weekly', interval: 1, weekdays: [7], until: null },
    }),
    newTask({
      id: 'sample-task-his',
      title: 'Esquema de la Restauración',
      subjectId: HIS,
      dueDate: day(-2),
      durationMin: 45,
      priority: 'medium',
    }),
    newTask({
      id: 'sample-task-done1',
      title: 'Problemas de sistemas de ecuaciones',
      subjectId: MAT,
      dueDate: day(-3),
      durationMin: 50,
      status: 'done',
      completedAt: Date.now() - 3 * 86_400_000,
    }),
    newTask({
      id: 'sample-task-done2',
      title: 'Leer «Luces de bohemia» (escenas I-VI)',
      subjectId: LEN,
      dueDate: day(-1),
      status: 'done',
      completedAt: Date.now() - 86_400_000,
    }),
    newTask({
      id: 'sample-task-done3',
      title: 'Workbook: Unit 5, exercises 1-6',
      subjectId: ING,
      dueDate: today,
      durationMin: 30,
      status: 'done',
      completedAt: Date.now() - 3_600_000,
    }),
  ];
  for (const t of tasks) ops.push({ c: 'tasks', put: { ...t, order: (order += 1) } });

  /* Eventos */
  const monday = weekStartISO(today);
  const events = [
    newEvent({
      id: 'sample-ev-train',
      title: 'Entrenamiento de baloncesto',
      type: 'personal',
      date: addDaysISO(monday, 1),
      allDay: false,
      startTime: '18:00',
      endTime: '19:30',
      location: 'Polideportivo municipal',
      recurrence: { freq: 'weekly', interval: 1, weekdays: [2, 4], until: course.endDate >= today ? course.endDate : null },
    }),
    newEvent({
      id: 'sample-ev-tut',
      title: 'Tutoría con la orientadora',
      type: 'event',
      date: day(4),
      allDay: false,
      startTime: '12:40',
      endTime: '13:10',
      location: 'Departamento de Orientación',
      reminders: [{ id: 'sample-r10', offsetMin: 60, at: null }],
    }),
    newEvent({
      id: 'sample-ev-museo',
      title: 'Excursión al Museo de Ciencias',
      type: 'event',
      date: day(11),
      allDay: true,
      notes: 'Llevar la autorización firmada y algo de comer.',
    }),
    newEvent({
      id: 'sample-ev-cumple',
      title: 'Cumpleaños de Lucía',
      type: 'personal',
      date: day(7),
      allDay: true,
    }),
  ];
  for (const e of events) ops.push({ c: 'events', put: e });

  /* Sesiones pasadas y tiempo real de estudio (para las estadísticas) */
  const cycle = [MAT, QUI, LEN, MAT, HIS, QUI, ING];
  const minutes = [50, 45, 30, 60, 40, 55, 25, 35];
  let li = 0;
  for (let d = 24; d >= 1; d--) {
    const date = day(-d);
    const wd = isoWeekday(date);
    if (wd === 7) continue;
    const subjectId = cycle[d % cycle.length];
    const planned = wd === 6 ? 90 : 50;
    if (d <= 12) {
      // Últimos días: había sesión planificada. Algunas no se completaron.
      const skipped = d === 9 || d === 4;
      const partial = d === 6;
      const doneMin = skipped ? 0 : partial ? 25 : planned;
      const sid = `sample-ses-${d}`;
      ops.push({
        c: 'sessions',
        put: newSession({
          id: sid,
          title: subjects.find((s) => s.id === subjectId)?.name ?? 'Estudio',
          date,
          startTime: wd === 6 ? '10:30' : '17:00',
          durationMin: planned,
          kind: d % 3 === 0 ? 'review' : 'study',
          subjectId,
          status: skipped || partial ? 'skipped' : 'done',
          doneMin,
          auto: false,
          locked: true,
        }),
      });
      if (doneMin > 0) {
        li += 1;
        ops.push({
          c: 'logs',
          put: newLog({
            id: `sample-log-${li}`,
            subjectId,
            sessionId: sid,
            date,
            startedAt: new Date(`${date}T17:00:00`).getTime(),
            minutes: doneMin,
            source: 'session',
          }),
        });
      }
    }
    // Tiempo extra con el temporizador.
    if (d % 2 === 0 || d > 12) {
      li += 1;
      ops.push({
        c: 'logs',
        put: newLog({
          id: `sample-log-${li}`,
          subjectId: cycle[(d + 3) % cycle.length],
          date,
          startedAt: new Date(`${date}T19:00:00`).getTime(),
          minutes: minutes[d % minutes.length],
          source: d % 4 === 0 ? 'manual' : 'timer',
        }),
      });
    }
  }
  // Hoy ya se ha estudiado un poco.
  ops.push({
    c: 'logs',
    put: newLog({ id: 'sample-log-hoy', subjectId: ING, date: today, startedAt: Date.now() - 5_400_000, minutes: 25, source: 'timer' }),
  });

  commit(ops);

  // Plan de estudio automático para los exámenes de ejemplo.
  try {
    const plan = generatePlan({ data: getData(), today });
    replaceAutoSessions(plan.sessions);
  } catch (err) {
    console.error('[sample] No se pudo generar el plan de ejemplo', err);
  }
  return true;
}

/* ───────────── borrado ───────────── */

/**
 * Elimina los datos de ejemplo: las asignaturas de ejemplo con todo lo que
 * cuelga de ellas (notas, exámenes, sesiones y tiempo de estudio) y el resto de
 * registros de ejemplo. Las tareas y eventos creados por el usuario dentro de
 * una asignatura de ejemplo se conservan, ya sin asignatura.
 */
export function removeSampleData(): number {
  const d = getData();
  const ops: Op[] = [];
  const examGone = (id: ID | null) => isSample(id) || (!!id && d.exams.some((e) => e.id === id && isSample(e.subjectId)));

  for (const s of d.subjects) if (isSample(s.id)) ops.push({ c: 'subjects', del: s.id });
  for (const e of d.exams) if (isSample(e.id) || isSample(e.subjectId)) ops.push({ c: 'exams', del: e.id });
  for (const g of d.grades) if (isSample(g.id) || isSample(g.subjectId)) ops.push({ c: 'grades', del: g.id });
  for (const s of d.sessions) {
    if (isSample(s.id) || isSample(s.subjectId) || examGone(s.examId) || isSample(s.taskId)) ops.push({ c: 'sessions', del: s.id });
  }
  for (const l of d.logs) if (isSample(l.id) || isSample(l.subjectId)) ops.push({ c: 'logs', del: l.id });
  for (const t of d.tasks) {
    if (isSample(t.id)) ops.push({ c: 'tasks', del: t.id });
    else if (isSample(t.subjectId)) ops.push({ c: 'tasks', put: { ...t, subjectId: null } });
  }
  for (const e of d.events) {
    if (isSample(e.id)) ops.push({ c: 'events', del: e.id });
    else if (isSample(e.subjectId)) ops.push({ c: 'events', put: { ...e, subjectId: null } });
  }
  commit(ops);
  return ops.length;
}
