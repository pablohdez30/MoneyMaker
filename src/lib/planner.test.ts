import { describe, expect, it } from 'vitest';
import { availabilityFor, generatePlan, missedSessions } from './planner';
import { addDaysISO, isoWeekday, timeToMin } from './dates';
import { defaultSettings, newCourse, newEvent, newExam, newSession, newSubject, newTopic } from '@/state/defaults';
import type { AppData, StudySession, Subject, TopicStatus } from '@/types';

const TODAY = '2026-12-07'; // lunes

function baseData(): AppData {
  const settings = defaultSettings();
  // Disponibilidad uniforme para que las cuentas sean fáciles de comprobar.
  for (const d of [1, 2, 3, 4, 5, 6, 7]) settings.planner.weekly[d] = { minutes: 120, start: '16:00', end: '21:00' };
  settings.planner.maxDailyMin = 240;
  settings.planner.sessionMin = 50;
  settings.planner.breakMin = 10;
  const course = newCourse({ id: 'c1', startDate: '2026-09-01', endDate: '2027-06-30' });
  return { courses: [course], subjects: [], tasks: [], events: [], exams: [], sessions: [], logs: [], grades: [], settings };
}

function subjectWithTopics(data: AppData, id: string, n: number, estMin = 60, difficulty = 3): Subject {
  const s = newSubject(data.courses[0], { id, name: `Asignatura ${id}`, difficulty, defaultTopicMin: estMin });
  s.topics = Array.from({ length: n }, (_, i) => ({ ...newTopic(`Tema ${i + 1}`), id: `${id}-t${i + 1}` }));
  data.subjects.push(s);
  return s;
}

function minutesByDate(sessions: StudySession[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const s of sessions) out[s.date] = (out[s.date] ?? 0) + s.durationMin;
  return out;
}

function assertNoOverlap(sessions: StudySession[]) {
  const byDate = new Map<string, StudySession[]>();
  for (const s of sessions) byDate.set(s.date, [...(byDate.get(s.date) ?? []), s]);
  for (const list of byDate.values()) {
    const timed = list.filter((s) => s.startTime).sort((a, b) => a.startTime!.localeCompare(b.startTime!));
    for (let i = 1; i < timed.length; i++) {
      const prevEnd = timeToMin(timed[i - 1].startTime!) + timed[i - 1].durationMin;
      expect(timeToMin(timed[i].startTime!)).toBeGreaterThanOrEqual(prevEnd);
    }
  }
}

describe('planificador: reparto básico', () => {
  it('reparte 8 temas en 10 días con repasos, ejercicios y repaso final', () => {
    const data = baseData();
    const subject = subjectWithTopics(data, 'qui', 8, 60);
    const exam = newExam({ id: 'e1', title: 'Examen de Química', subjectId: subject.id, date: addDaysISO(TODAY, 10) });
    data.exams.push(exam);
    const plan = generatePlan({ data, today: TODAY, now: '08:00' });

    const report = plan.reports[0];
    expect(report.status).toBe('ok');
    expect(report.unscheduledMin).toBe(0);

    // Todos los temas se estudian completos y antes del examen.
    const study = plan.sessions.filter((s) => s.kind === 'study');
    for (const topic of subject.topics) {
      const total = study.filter((s) => s.topicId === topic.id).reduce((t, s) => t + s.durationMin, 0);
      expect(total).toBe(60);
    }
    expect(plan.sessions.every((s) => s.date >= TODAY && s.date < exam.date)).toBe(true);

    // Hay repasos, ejercicios y un repaso general el día anterior al examen.
    expect(plan.sessions.some((s) => s.kind === 'review')).toBe(true);
    expect(plan.sessions.some((s) => s.kind === 'practice')).toBe(true);
    const finalReview = plan.sessions.filter((s) => s.kind === 'final_review');
    expect(finalReview.reduce((t, s) => t + s.durationMin, 0)).toBe(60);
    expect(finalReview.every((s) => s.date === addDaysISO(exam.date, -1))).toBe(true);

    // Cada repaso va después de haber estudiado su tema.
    for (const review of plan.sessions.filter((s) => s.kind === 'review')) {
      const lastStudy = study.filter((s) => s.topicId === review.topicId).map((s) => s.date).sort().pop()!;
      expect(review.date >= lastStudy).toBe(true);
    }

    // No se supera la disponibilidad de ningún día y el estudio se reparte (no todo al principio).
    const perDay = minutesByDate(plan.sessions);
    for (const minutes of Object.values(perDay)) expect(minutes).toBeLessThanOrEqual(120);
    expect(Object.keys(perDay).length).toBeGreaterThanOrEqual(8);
    assertNoOverlap(plan.sessions);

    // Las sesiones caen dentro de la franja configurada.
    for (const s of plan.sessions) {
      expect(timeToMin(s.startTime!)).toBeGreaterThanOrEqual(16 * 60);
      expect(timeToMin(s.startTime!) + s.durationMin).toBeLessThanOrEqual(21 * 60);
    }
  });

  it('respeta el máximo de horas diarias y los días de descanso', () => {
    const data = baseData();
    for (const d of [1, 2, 3, 4, 5, 6]) data.settings.planner.weekly[d].minutes = 300;
    data.settings.planner.weekly[7].minutes = 0; // domingo libre
    data.settings.planner.maxDailyMin = 90;
    const restDate = addDaysISO(TODAY, 2);
    data.settings.planner.restDates = [restDate];
    const subject = subjectWithTopics(data, 'mat', 10, 90);
    data.exams.push(newExam({ id: 'e1', title: 'Mates', subjectId: subject.id, date: addDaysISO(TODAY, 14) }));
    const plan = generatePlan({ data, today: TODAY, now: '08:00' });
    const perDay = minutesByDate(plan.sessions);
    for (const [date, minutes] of Object.entries(perDay)) {
      expect(minutes).toBeLessThanOrEqual(90);
      expect(isoWeekday(date)).not.toBe(7);
      expect(date).not.toBe(restDate);
    }
    expect(availabilityFor(data.settings.planner, restDate)).toBe(0);
  });

  it('usa la disponibilidad concreta de una fecha', () => {
    const data = baseData();
    const day = addDaysISO(TODAY, 1);
    data.settings.planner.overrides[day] = 30;
    const subject = subjectWithTopics(data, 'his', 6, 60);
    data.exams.push(newExam({ id: 'e1', title: 'Historia', subjectId: subject.id, date: addDaysISO(TODAY, 5) }));
    const plan = generatePlan({ data, today: TODAY, now: '08:00' });
    expect(minutesByDate(plan.sessions)[day] ?? 0).toBeLessThanOrEqual(30);
  });

  it('no pisa clases ni actividades personales', () => {
    const data = baseData();
    const subject = subjectWithTopics(data, 'fis', 6, 60);
    subject.schedule = [1, 2, 3, 4, 5].map((weekday) => ({ id: `sl${weekday}`, weekday, start: '16:00', end: '17:00', room: '' }));
    const busyDay = addDaysISO(TODAY, 1);
    data.events.push(
      newEvent({ id: 'ev1', title: 'Entrenamiento', type: 'personal', date: busyDay, allDay: false, startTime: '17:30', endTime: '19:30' }),
    );
    data.exams.push(newExam({ id: 'e1', title: 'Física', subjectId: subject.id, date: addDaysISO(TODAY, 6) }));
    const plan = generatePlan({ data, today: TODAY, now: '08:00' });
    expect(plan.sessions.length).toBeGreaterThan(0);
    for (const s of plan.sessions) {
      const start = timeToMin(s.startTime!);
      const end = start + s.durationMin;
      if (isoWeekday(s.date) <= 5) expect(start).toBeGreaterThanOrEqual(17 * 60); // después de clase
      if (s.date === busyDay) expect(end <= 17 * 60 + 30 || start >= 19 * 60 + 30).toBe(true);
    }
    assertNoOverlap(plan.sessions);
  });

  it('hoy solo planifica a partir de la hora actual', () => {
    const data = baseData();
    const subject = subjectWithTopics(data, 'bio', 4, 60);
    data.exams.push(newExam({ id: 'e1', title: 'Bio', subjectId: subject.id, date: addDaysISO(TODAY, 3) }));
    const plan = generatePlan({ data, today: TODAY, now: '19:42' });
    for (const s of plan.sessions.filter((x) => x.date === TODAY)) {
      expect(timeToMin(s.startTime!)).toBeGreaterThanOrEqual(19 * 60 + 45);
    }
    const late = generatePlan({ data, today: TODAY, now: '22:30' });
    expect(late.sessions.some((s) => s.date === TODAY)).toBe(false);
  });
});

describe('planificador: avisos de sobrecarga', () => {
  it('avisa cuando no es realista y no sobrecarga los días', () => {
    const data = baseData();
    const subject = subjectWithTopics(data, 'der', 10, 120);
    data.exams.push(newExam({ id: 'e1', title: 'Derecho', subjectId: subject.id, date: addDaysISO(TODAY, 2) }));
    const plan = generatePlan({ data, today: TODAY, now: '08:00' });
    const report = plan.reports[0];
    expect(report.status).toBe('impossible');
    expect(report.unscheduledMin).toBeGreaterThan(0);
    expect(report.requiredMin).toBeGreaterThan(report.capacityMin);
    expect(plan.warnings.length).toBeGreaterThan(0);
    for (const minutes of Object.values(minutesByDate(plan.sessions))) expect(minutes).toBeLessThanOrEqual(120);
    // Con poco tiempo se prioriza estudiar frente a repasar.
    expect(plan.sessions.every((s) => s.kind === 'study')).toBe(true);
  });

  it('recorta repasos antes que temas cuando va justo', () => {
    const data = baseData();
    const subject = subjectWithTopics(data, 'eco', 6, 60); // 360 min de estudio
    data.exams.push(newExam({ id: 'e1', title: 'Economía', subjectId: subject.id, date: addDaysISO(TODAY, 3) })); // 3 días × 120 = 360
    const plan = generatePlan({ data, today: TODAY, now: '08:00' });
    const report = plan.reports[0];
    expect(report.status).toBe('tight');
    expect(report.trimmedMin).toBeGreaterThan(0);
    const study = plan.sessions.filter((s) => s.kind === 'study').reduce((t, s) => t + s.durationMin, 0);
    expect(study).toBe(360);
  });

  it('indica cuando no hay ningún hueco antes del examen', () => {
    const data = baseData();
    for (const d of [1, 2, 3, 4, 5, 6, 7]) data.settings.planner.weekly[d].minutes = 0;
    const subject = subjectWithTopics(data, 'lat', 3, 60);
    data.exams.push(newExam({ id: 'e1', title: 'Latín', subjectId: subject.id, date: addDaysISO(TODAY, 4) }));
    const plan = generatePlan({ data, today: TODAY, now: '08:00' });
    expect(plan.reports[0].status).toBe('no_time');
    expect(plan.sessions).toHaveLength(0);
  });
});

describe('planificador: varias asignaturas', () => {
  it('planifica dos exámenes a la vez sin pasarse de la fecha de cada uno', () => {
    const data = baseData();
    const a = subjectWithTopics(data, 'a', 5, 60, 5);
    const b = subjectWithTopics(data, 'b', 5, 60, 2);
    data.exams.push(newExam({ id: 'ea', title: 'Examen A', subjectId: a.id, date: addDaysISO(TODAY, 6) }));
    data.exams.push(newExam({ id: 'eb', title: 'Examen B', subjectId: b.id, date: addDaysISO(TODAY, 12) }));
    const plan = generatePlan({ data, today: TODAY, now: '08:00' });
    expect(plan.reports.map((r) => r.status)).toEqual(['ok', 'ok']);
    for (const s of plan.sessions) {
      const exam = data.exams.find((e) => e.id === s.examId)!;
      expect(s.date < exam.date).toBe(true);
    }
    for (const minutes of Object.values(minutesByDate(plan.sessions))) expect(minutes).toBeLessThanOrEqual(120);
    assertNoOverlap(plan.sessions);
    // Los primeros días se trabaja en ambas asignaturas.
    const firstWeek = plan.sessions.filter((s) => s.date < addDaysISO(TODAY, 6));
    expect(new Set(firstWeek.map((s) => s.subjectId)).size).toBe(2);
  });

  it('el examen más cercano tiene preferencia cuando el tiempo no alcanza', () => {
    const data = baseData();
    const a = subjectWithTopics(data, 'a', 4, 60);
    const b = subjectWithTopics(data, 'b', 12, 60);
    data.exams.push(newExam({ id: 'ea', title: 'Cercano', subjectId: a.id, date: addDaysISO(TODAY, 3) }));
    data.exams.push(newExam({ id: 'eb', title: 'Lejano', subjectId: b.id, date: addDaysISO(TODAY, 5) }));
    const plan = generatePlan({ data, today: TODAY, now: '08:00' });
    const near = plan.reports.find((r) => r.goalId === 'ea')!;
    const far = plan.reports.find((r) => r.goalId === 'eb')!;
    expect(near.unscheduledMin).toBe(0);
    expect(far.status).toBe('impossible');
  });

  it('dentro del día coloca primero la asignatura más difícil', () => {
    const data = baseData();
    const easy = subjectWithTopics(data, 'facil', 3, 50, 1);
    const hard = subjectWithTopics(data, 'dificil', 3, 50, 5);
    data.exams.push(newExam({ id: 'e1', title: 'Fácil', subjectId: easy.id, date: addDaysISO(TODAY, 4) }));
    data.exams.push(newExam({ id: 'e2', title: 'Difícil', subjectId: hard.id, date: addDaysISO(TODAY, 4) }));
    const plan = generatePlan({ data, today: TODAY, now: '08:00' });
    const mixedDay = Object.entries(
      plan.sessions.reduce<Record<string, StudySession[]>>((acc, s) => ((acc[s.date] = [...(acc[s.date] ?? []), s]), acc), {}),
    ).find(([, list]) => new Set(list.map((s) => s.subjectId)).size === 2);
    expect(mixedDay).toBeDefined();
    const sorted = mixedDay![1].slice().sort((x, y) => x.startTime!.localeCompare(y.startTime!));
    expect(sorted[0].subjectId).toBe(hard.id);
  });
});

describe('planificador: reorganizar sin perder el progreso', () => {
  it('no vuelve a planificar lo ya estudiado y recoloca lo que no se hizo', () => {
    const data = baseData();
    const subject = subjectWithTopics(data, 'qui', 8, 60);
    const exam = newExam({ id: 'e1', title: 'Química', subjectId: subject.id, date: addDaysISO(TODAY, 10) });
    data.exams.push(exam);
    const first = generatePlan({ data, today: TODAY, now: '08:00' });
    data.sessions = first.sessions;

    // Día 1 hecho; los días 2 y 3 no se estudia nada.
    const day1 = data.sessions.filter((s) => s.date === TODAY);
    expect(day1.length).toBeGreaterThan(0);
    const doneTopics = new Set<string>();
    for (const s of day1) {
      s.status = 'done';
      s.doneMin = s.durationMin;
      if (s.kind === 'study' && s.topicId) doneTopics.add(s.topicId);
    }
    for (const t of subject.topics) {
      if (!doneTopics.has(t.id)) continue;
      const total = day1.filter((s) => s.topicId === t.id && s.kind === 'study').reduce((x, s) => x + s.durationMin, 0);
      t.status = (total >= 60 ? 'studied' : 'in_progress') as TopicStatus;
    }
    const newToday = addDaysISO(TODAY, 3);
    expect(missedSessions(data.sessions, newToday).length).toBeGreaterThan(0);

    // Reorganizar: se conservan las hechas y se sustituye el resto.
    const again = generatePlan({ data, today: newToday, now: '08:00' });
    const kept = data.sessions.filter((s) => s.status === 'done');
    const all = [...kept, ...again.sessions];

    expect(again.sessions.every((s) => s.date >= newToday && s.date < exam.date)).toBe(true);
    // Cada tema suma exactamente su tiempo de estudio entre lo hecho y lo nuevo: nada se pierde ni se duplica.
    for (const topic of subject.topics) {
      const total = all.filter((s) => s.kind === 'study' && s.topicId === topic.id).reduce((t, s) => t + s.durationMin, 0);
      expect(total).toBe(60);
    }
    expect(again.reports[0].unscheduledMin).toBe(0);
    for (const minutes of Object.values(minutesByDate(again.sessions))) expect(minutes).toBeLessThanOrEqual(120);
  });

  it('descuenta el progreso parcial de una sesión a medias', () => {
    const data = baseData();
    const subject = subjectWithTopics(data, 'geo', 2, 60);
    data.exams.push(newExam({ id: 'e1', title: 'Geografía', subjectId: subject.id, date: addDaysISO(TODAY, 5) }));
    subject.topics[0].status = 'in_progress';
    data.sessions.push(
      newSession({
        id: 's-parcial',
        date: addDaysISO(TODAY, -1),
        startTime: '17:00',
        durationMin: 60,
        doneMin: 25,
        status: 'skipped',
        kind: 'study',
        subjectId: subject.id,
        examId: 'e1',
        topicId: subject.topics[0].id,
        auto: true,
        locked: false,
      }),
    );
    const plan = generatePlan({ data, today: TODAY, now: '08:00' });
    const remaining = plan.sessions
      .filter((s) => s.kind === 'study' && s.topicId === subject.topics[0].id)
      .reduce((t, s) => t + s.durationMin, 0);
    expect(remaining).toBe(35);
  });

  it('respeta las sesiones fijadas a mano', () => {
    const data = baseData();
    const subject = subjectWithTopics(data, 'ing', 3, 60);
    data.exams.push(newExam({ id: 'e1', title: 'Inglés', subjectId: subject.id, date: addDaysISO(TODAY, 5) }));
    const manual = newSession({
      id: 's-manual',
      date: addDaysISO(TODAY, 1),
      startTime: '18:00',
      durationMin: 60,
      kind: 'study',
      subjectId: subject.id,
      examId: 'e1',
      topicId: subject.topics[0].id,
      auto: false,
      locked: true,
    });
    data.sessions.push(manual);
    const plan = generatePlan({ data, today: TODAY, now: '08:00' });
    // El tema 1 ya está cubierto por la sesión manual.
    expect(plan.sessions.some((s) => s.kind === 'study' && s.topicId === subject.topics[0].id)).toBe(false);
    // Ninguna sesión nueva se solapa con ella ni se supera el tope del día.
    for (const s of plan.sessions.filter((x) => x.date === manual.date)) {
      const start = timeToMin(s.startTime!);
      expect(start + s.durationMin <= 18 * 60 || start >= 19 * 60).toBe(true);
    }
    expect((minutesByDate(plan.sessions)[manual.date] ?? 0) + 60).toBeLessThanOrEqual(120);
  });

  it('tiene en cuenta el estado de los temas', () => {
    const data = baseData();
    const subject = subjectWithTopics(data, 'fil', 4, 60);
    subject.topics[0].status = 'mastered';
    subject.topics[1].status = 'studied';
    subject.topics[2].status = 'needs_review';
    data.exams.push(newExam({ id: 'e1', title: 'Filosofía', subjectId: subject.id, date: addDaysISO(TODAY, 7) }));
    const plan = generatePlan({ data, today: TODAY, now: '08:00' });
    const kinds = (topicIndex: number) =>
      plan.sessions.filter((s) => s.topicId === subject.topics[topicIndex].id).map((s) => s.kind);
    expect(kinds(0)).toEqual([]); // dominado: solo entra en el repaso general
    expect(new Set(kinds(1))).toEqual(new Set(['review']));
    expect(new Set(kinds(2))).toEqual(new Set(['review']));
    expect(kinds(3)).toContain('study');
  });
});
