import { tidy } from '@/lib/format';
import { commit, getData, type Op } from '@/state/store';
import type { Course } from '@/types';

/**
 * Cambia la nota máxima de la escala de un curso (p. ej. de 10 a 20) y adapta
 * todo lo que está expresado en esa escala: aprobado, objetivos, mínimos y
 * topes. Las notas no se tocan: cada una guarda su propia nota máxima y se
 * convierte a la escala del curso al calcular.
 */
export function rescaleCourse(course: Course, scaleMax: number): void {
  const old = course.scaleMax;
  if (!(scaleMax > 0) || !(old > 0) || scaleMax === old) return;
  const f = scaleMax / old;
  const conv = (n: number | null): number | null => (n === null ? null : tidy(n * f));
  const data = getData();
  const ops: Op[] = [{ c: 'courses', put: { ...course, scaleMax, passMark: tidy(course.passMark * f) } }];
  const subjectIds = new Set<string>();
  for (const s of data.subjects) {
    if (s.courseId !== course.id) continue;
    subjectIds.add(s.id);
    const periods = Object.fromEntries(
      Object.entries(s.grading.periods).map(([pid, cfg]) => [
        pid,
        { ...cfg, categories: cfg.categories.map((c) => ({ ...c, minGrade: conv(c.minGrade) })) },
      ]),
    );
    ops.push({
      c: 'subjects',
      put: {
        ...s,
        targetGrade: conv(s.targetGrade),
        grading: {
          ...s.grading,
          periods,
          minPeriodGrade: conv(s.grading.minPeriodGrade),
          failCap: conv(s.grading.failCap),
          recovery: { ...s.grading.recovery, cap: conv(s.grading.recovery.cap) },
        },
      },
    });
  }
  for (const e of data.exams) {
    if (e.subjectId && subjectIds.has(e.subjectId) && e.targetGrade !== null) {
      ops.push({ c: 'exams', put: { ...e, targetGrade: conv(e.targetGrade) } });
    }
  }
  commit(ops);
}

/** Copia los pesos por defecto de las evaluaciones del curso a todas sus asignaturas. */
export function applyPeriodWeights(course: Course): number {
  const data = getData();
  const ops: Op[] = [];
  for (const s of data.subjects) {
    if (s.courseId !== course.id) continue;
    const periods = { ...s.grading.periods };
    let changed = false;
    for (const p of course.periods) {
      const cfg = periods[p.id];
      if (cfg && cfg.weight !== p.defaultWeight) {
        periods[p.id] = { ...cfg, weight: p.defaultWeight };
        changed = true;
      }
    }
    if (changed) ops.push({ c: 'subjects', put: { ...s, grading: { ...s.grading, periods } } });
  }
  commit(ops);
  return ops.length;
}
