/** Pruebas de las exportaciones: calendario (ICS) y notas (CSV). */
import { describe, expect, it } from 'vitest';
import { buildGradesCSV } from './csv';
import { buildICS } from './ics';
import { defaultSettings, newCourse, newEvent, newExam, newGrade, newSession, newSubject, newTask } from '@/state/defaults';
import type { AppData, Course, Subject } from '@/types';

function baseData(): { data: AppData; course: Course; subject: Subject } {
  const course = newCourse({ id: 'c1', name: 'Curso 2026/27', startDate: '2026-09-01', endDate: '2027-06-30' });
  const subject = newSubject(course, {
    id: 'mat',
    name: 'Matemáticas',
    teacher: 'Carmen Ruiz',
    schedule: [{ id: 'h1', weekday: 3, start: '10:20', end: '11:15', room: 'Aula 2.4' }],
  });
  const p1 = course.periods[0].id;
  subject.grading.periods[p1].categories = [
    { id: 'par', name: 'Exámenes parciales', weight: 30, itemWeighting: 'equal', minGrade: null, minScope: 'average' },
    { id: 'glo', name: 'Examen global', weight: 50, itemWeighting: 'equal', minGrade: null, minScope: 'average' },
    { id: 'act', name: 'Actividades', weight: 20, itemWeighting: 'equal', minGrade: null, minScope: 'average' },
  ];
  const data: AppData = {
    courses: [course],
    subjects: [subject],
    tasks: [],
    events: [],
    exams: [],
    sessions: [],
    logs: [],
    grades: [],
    settings: { ...defaultSettings(), activeCourseId: course.id },
  };
  return { data, course, subject };
}

const unfold = (ics: string) => ics.replace(/\r\n /g, '');
const blocks = (ics: string) => unfold(ics).split('BEGIN:VEVENT').slice(1).map((b) => b.split('END:VEVENT')[0]);

describe('exportación ICS', () => {
  it('genera un calendario válido con exámenes, tareas, eventos, sesiones y clases', () => {
    const { data } = baseData();
    data.exams.push(
      newExam({
        id: 'e1',
        title: 'Parcial de Análisis',
        subjectId: 'mat',
        date: '2026-12-15',
        time: '08:30',
        durationMin: 55,
        location: 'Aula 2.4',
        reminders: [
          { id: 'r1', offsetMin: 1440, at: null },
          { id: 'r2', offsetMin: null, at: '2026-12-14T20:00' },
        ],
      }),
    );
    data.tasks.push(
      newTask({ id: 't1', title: 'Comentario; con, signos', kind: 'delivery', dueDate: '2026-12-05', description: 'Línea 1\nLínea 2', reminders: [{ id: 'r3', offsetMin: 1440, at: null }] }),
      newTask({ id: 't2', title: 'Ya hecha', dueDate: '2026-12-06', status: 'done' }),
    );
    data.events.push(
      newEvent({
        id: 'v1',
        title: 'Entrenamiento',
        type: 'personal',
        date: '2026-12-01',
        allDay: false,
        startTime: '18:00',
        endTime: '19:30',
        recurrence: { freq: 'weekly', interval: 1, weekdays: [2, 4], until: '2027-06-30' },
        exceptions: ['2026-12-24'],
      }),
      newEvent({ id: 'v2', title: 'Excursión', date: '2026-12-13', allDay: true }),
    );
    data.sessions.push(newSession({ id: 's1', title: 'Estudiar: Límites', date: '2026-12-03', startTime: '17:00', durationMin: 50, subjectId: 'mat' }));

    const ics = buildICS(data);
    expect(ics.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n')).toBe(true);
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
    // Todas las líneas terminan en CRLF y ninguna supera los 75 octetos.
    expect(ics.replace(/\r\n/g, '').includes('\n')).toBe(false);
    for (const line of ics.split('\r\n')) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);

    const events = blocks(ics);
    // examen + tarea pendiente + 2 eventos + sesión + clase (la tarea hecha no se exporta)
    expect(events).toHaveLength(6);

    const exam = events.find((b) => b.includes('UID:exam-e1@'))!;
    expect(exam).toContain('DTSTART:20261215T083000');
    expect(exam).toContain('DTEND:20261215T092500');
    expect(exam).toContain('SUMMARY:Examen: Parcial de Análisis');
    expect(exam).toContain('LOCATION:Aula 2.4');
    expect(exam).toContain('TRIGGER:-PT1440M');
    expect(exam).toMatch(/TRIGGER;VALUE=DATE-TIME:\d{8}T\d{6}Z/);

    const task = events.find((b) => b.includes('UID:task-t1@'))!;
    expect(task).toContain('DTSTART;VALUE=DATE:20261205');
    expect(task).toContain('DTEND;VALUE=DATE:20261206');
    expect(task).toContain('SUMMARY:Entrega: Comentario\\; con\\, signos');
    expect(task).toContain('DESCRIPTION:Línea 1\\nLínea 2');
    // «1 día antes» de algo sin hora: se cuenta desde la hora de referencia (09:00) → 15 h antes de medianoche.
    expect(task).toContain('TRIGGER:-PT900M');
    expect(ics).not.toContain('task-t2');

    const training = events.find((b) => b.includes('UID:event-v1@'))!;
    expect(training).toContain('RRULE:FREQ=WEEKLY;BYDAY=TU,TH;UNTIL=20270630T235959');
    expect(training).toContain('EXDATE:20261224T180000');

    const trip = events.find((b) => b.includes('UID:event-v2@'))!;
    expect(trip).toContain('DTSTART;VALUE=DATE:20261213');
    expect(trip).toContain('DTEND;VALUE=DATE:20261214');

    const klass = events.find((b) => b.includes('UID:class-mat-h1@'))!;
    // Primer miércoles del curso.
    expect(klass).toContain('DTSTART:20260902T102000');
    expect(klass).toContain('RRULE:FREQ=WEEKLY;BYDAY=WE;UNTIL=20270630T235959');
  });

  it('respeta los filtros y la fecha de inicio', () => {
    const { data } = baseData();
    data.exams.push(newExam({ id: 'old', title: 'Pasado', date: '2026-10-01' }), newExam({ id: 'new', title: 'Futuro', date: '2026-12-20' }));
    const ics = buildICS(data, { from: '2026-12-01', classes: false, events: false, tasks: false, sessions: false });
    expect(blocks(ics)).toHaveLength(1);
    expect(ics).toContain('exam-new');
  });
});

describe('exportación CSV de notas', () => {
  it('incluye cada nota, las pendientes y el resumen con la media ponderada', () => {
    const { data, course } = baseData();
    const p1 = course.periods[0].id;
    data.grades.push(
      newGrade({ id: 'g1', subjectId: 'mat', periodId: p1, categoryId: 'par', name: 'Parcial 1', date: '2026-10-20', score: 7 }),
      newGrade({ id: 'g2', subjectId: 'mat', periodId: p1, categoryId: 'par', name: 'Parcial 2; "difícil"', date: '2026-11-10', score: 9 }),
      newGrade({ id: 'g3', subjectId: 'mat', periodId: p1, categoryId: 'glo', name: 'Global', date: '2026-11-28', score: 8 }),
      newGrade({ id: 'g4', subjectId: 'mat', periodId: p1, categoryId: 'act', name: 'Actividades', score: 9 }),
      newGrade({ id: 'g5', subjectId: 'mat', periodId: course.periods[1].id, categoryId: subjectCategory(data, 1), name: 'Pendiente', score: null }),
    );
    const csv = buildGradesCSV(data, course.id);
    const lines = csv.split('\r\n');
    expect(lines[0].split(';')[0]).toBe('Curso');
    expect(csv).toContain('Curso 2026/27;Matemáticas;1.ª evaluación;Exámenes parciales;Parcial 1;20/10/2026;7;10;7;15;Calificada;');
    // Los campos con «;» o comillas van entrecomillados.
    expect(csv).toContain('"Parcial 2; ""difícil"""');
    expect(csv).toContain(';Pendiente;');
    // 30 % · 8 + 50 % · 8 + 20 % · 9 = 8,2
    expect(csv).toContain('Curso 2026/27;Matemáticas;1.ª evaluación;8,2;Definitiva;');
    // La 2.ª evaluación solo tiene una nota pendiente: no hay media (no cuenta como cero).
    expect(lines.some((l) => l.startsWith('Curso 2026/27;Matemáticas;2.ª evaluación;;Provisional'))).toBe(true);
    expect(csv).toContain('Curso 2026/27;Matemáticas;NOTA FINAL DEL CURSO;8,2;Provisional;');
  });
});

function subjectCategory(data: AppData, periodIndex: number): string {
  const s = data.subjects[0];
  const pid = data.courses[0].periods[periodIndex].id;
  return s.grading.periods[pid].categories[0].id;
}
