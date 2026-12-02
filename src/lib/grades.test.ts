import { describe, expect, it } from 'vitest';
import {
  applyRounding,
  evalCourse,
  evalPeriod,
  gradingWarnings,
  overallAverage,
  requiredScore,
  summarizeCourse,
  summarizePeriod,
  type GradeContext,
} from './grades';
import { newCategory, newCourse, newGrade, newSubject } from '@/state/defaults';
import type { Course, GradeCategory, GradeItem, Subject } from '@/types';

/** Matemáticas con el ejemplo del enunciado: parciales 30 %, global 50 %, actividades 20 %. */
function setup() {
  const course: Course = newCourse({ id: 'c1' });
  const [p1, p2, p3, pf] = course.periods;
  const parciales: GradeCategory = { ...newCategory('Exámenes parciales', 30), id: 'parciales' };
  const global: GradeCategory = { ...newCategory('Examen global', 50), id: 'global' };
  const actividades: GradeCategory = { ...newCategory('Actividades', 20), id: 'actividades' };
  const subject: Subject = newSubject(course, { id: 's1', name: 'Matemáticas' });
  const cats = () => [{ ...parciales }, { ...global }, { ...actividades }];
  subject.grading.periods = {
    [p1.id]: { weight: 30, categories: cats() },
    [p2.id]: { weight: 30, categories: cats() },
    [p3.id]: { weight: 40, categories: cats() },
    [pf.id]: { weight: 0, categories: [{ ...newCategory('Examen final', 100), id: 'final' }] },
  };
  let n = 0;
  const grade = (periodId: string, categoryId: string | null, score: number | null, extra: Partial<GradeItem> = {}) =>
    newGrade({
      id: `g${++n}`,
      createdAt: n,
      subjectId: subject.id,
      periodId,
      categoryId,
      score,
      maxScore: 10,
      name: `Nota ${n}`,
      ...extra,
    });
  const ctx = (items: GradeItem[]): GradeContext => ({ course, subject, items });
  return { course, subject, p1, p2, p3, pf, grade, ctx };
}

describe('media ponderada de una evaluación', () => {
  it('reproduce el ejemplo del enunciado: 8,20', () => {
    const { p1, grade, ctx } = setup();
    const items = [
      grade(p1.id, 'parciales', 7),
      grade(p1.id, 'parciales', 9),
      grade(p1.id, 'global', 8),
      grade(p1.id, 'actividades', 9),
    ];
    const ev = evalPeriod(ctx(items), p1.id);
    const byName = Object.fromEntries(ev.categories.map((c) => [c.category.id, c]));
    expect(byName.parciales.average).toBe(8);
    expect(byName.parciales.contribution).toBeCloseTo(2.4, 9);
    expect(byName.global.contribution).toBeCloseTo(4.0, 9);
    expect(byName.actividades.contribution).toBeCloseTo(1.8, 9);
    expect(ev.grade).toBeCloseTo(8.2, 9);
    const summary = summarizePeriod(ctx(items), p1.id);
    expect(summary.complete).toBe(true);
    expect(summary.definitive).toBeCloseTo(8.2, 9);
    expect(summary.gradedPct).toBeCloseTo(100, 6);
  });

  it('no cuenta dos veces el peso de la categoría: cada parcial vale el 15 % de la evaluación', () => {
    const { p1, grade, ctx } = setup();
    const items = [grade(p1.id, 'parciales', 7), grade(p1.id, 'parciales', 9), grade(p1.id, 'global', 8)];
    const ev = evalPeriod(ctx(items), p1.id);
    const parciales = ev.categories.find((c) => c.category.id === 'parciales')!;
    expect(parciales.items.map((i) => i.effectivePct)).toEqual([15, 15]);
    const total = ev.categories.flatMap((c) => c.items).reduce((t, i) => t + i.effectivePct, 0);
    expect(total).toBeCloseTo(80, 9); // 30 + 50; actividades aún no tiene notas
  });

  it('convierte notas con otra nota máxima a la escala del curso', () => {
    const { p1, grade, ctx } = setup();
    const items = [
      grade(p1.id, 'parciales', 35, { maxScore: 50 }), // 7 sobre 10
      grade(p1.id, 'parciales', 18, { maxScore: 20 }), // 9 sobre 10
      grade(p1.id, 'global', 80, { maxScore: 100 }),
      grade(p1.id, 'actividades', 9),
    ];
    expect(evalPeriod(ctx(items), p1.id).grade).toBeCloseTo(8.2, 9);
  });

  it('admite decimales', () => {
    const { p1, grade, ctx } = setup();
    const items = [grade(p1.id, 'parciales', 6.75), grade(p1.id, 'global', 7.25), grade(p1.id, 'actividades', 8.5)];
    // 6,75·0,3 + 7,25·0,5 + 8,5·0,2 = 2,025 + 3,625 + 1,7 = 7,35
    expect(evalPeriod(ctx(items), p1.id).grade).toBeCloseTo(7.35, 9);
  });
});

describe('notas pendientes', () => {
  it('lo pendiente no cuenta como cero: media provisional normalizada', () => {
    const { p1, grade, ctx } = setup();
    const items = [
      grade(p1.id, 'parciales', 7),
      grade(p1.id, 'parciales', null),
      grade(p1.id, 'global', null),
      grade(p1.id, 'actividades', 9),
    ];
    const s = summarizePeriod(ctx(items), p1.id);
    // (7·30 + 9·20) / 50 = 7,8
    expect(s.provisional).toBeCloseTo(7.8, 9);
    expect(s.definitive).toBeNull();
    expect(s.complete).toBe(false);
    expect(s.pendingCount).toBe(2);
    // Peor caso: (3,5·0,3) + 0 + 1,8 = 2,85. Mejor caso: (8,5·0,3) + 5 + 1,8 = 9,35.
    expect(s.min).toBeCloseTo(2.85, 9);
    expect(s.max).toBeCloseTo(9.35, 9);
    // Calificado: medio 30 % + 20 % = 35 %.
    expect(s.gradedPct).toBeCloseTo(35, 9);
  });

  it('una categoría sin notas mantiene la evaluación como provisional', () => {
    const { p1, grade, ctx } = setup();
    const items = [grade(p1.id, 'parciales', 6), grade(p1.id, 'actividades', 10)];
    const s = summarizePeriod(ctx(items), p1.id);
    expect(s.provisional).toBeCloseTo((6 * 30 + 10 * 20) / 50, 9);
    expect(s.complete).toBe(false);
    expect(s.max).toBeCloseTo(1.8 + 5 + 2, 9);
  });

  it('sin ninguna nota no hay media', () => {
    const { p1, ctx } = setup();
    const s = summarizePeriod(ctx([]), p1.id);
    expect(s.provisional).toBeNull();
    expect(s.min).toBe(0);
    expect(s.max).toBe(10);
  });
});

describe('porcentajes individuales dentro de una categoría', () => {
  it('pondera cada nota dentro de la categoría', () => {
    const { subject, p1, grade, ctx } = setup();
    subject.grading.periods[p1.id].categories[0].itemWeighting = 'custom';
    const items = [
      grade(p1.id, 'parciales', 6, { weight: 40 }),
      grade(p1.id, 'parciales', 9, { weight: 60 }),
      grade(p1.id, 'global', 8),
      grade(p1.id, 'actividades', 9),
    ];
    const ev = evalPeriod(ctx(items), p1.id);
    const parciales = ev.categories[0];
    expect(parciales.average).toBeCloseTo(7.8, 9);
    expect(parciales.items.map((i) => i.effectivePct)).toEqual([12, 18]);
    // 7,8·0,3 + 4 + 1,8 = 8,14
    expect(ev.grade).toBeCloseTo(8.14, 9);
  });

  it('normaliza y avisa si los porcentajes individuales no suman 100', () => {
    const { subject, p1, grade, ctx } = setup();
    subject.grading.periods[p1.id].categories[0].itemWeighting = 'custom';
    const items = [grade(p1.id, 'parciales', 6, { weight: 20 }), grade(p1.id, 'parciales', 9, { weight: 60 })];
    const ev = evalPeriod(ctx(items), p1.id);
    expect(ev.categories[0].average).toBeCloseTo((6 * 20 + 9 * 60) / 80, 9);
    const warnings = gradingWarnings(ctx(items));
    expect(warnings.some((w) => w.categoryId === 'parciales' && w.message.includes('80'))).toBe(true);
  });

  it('con una nota pendiente pondera solo las calificadas', () => {
    const { subject, p1, grade, ctx } = setup();
    subject.grading.periods[p1.id].categories[0].itemWeighting = 'custom';
    const items = [grade(p1.id, 'parciales', 6, { weight: 40 }), grade(p1.id, 'parciales', null, { weight: 60 })];
    const s = summarizePeriod(ctx(items), p1.id);
    expect(s.provisional).toBe(6);
    expect(s.gradedPct).toBeCloseTo(12, 9);
  });
});

describe('avisos de porcentajes', () => {
  it('avisa si las categorías no suman 100 y aun así normaliza', () => {
    const { subject, p1, grade, ctx } = setup();
    subject.grading.periods[p1.id].categories[2].weight = 10; // 30 + 50 + 10 = 90
    const items = [grade(p1.id, 'parciales', 8), grade(p1.id, 'global', 8), grade(p1.id, 'actividades', 8)];
    expect(evalPeriod(ctx(items), p1.id).grade).toBeCloseTo(8, 9);
    const w = gradingWarnings(ctx(items));
    expect(w.some((x) => x.periodId === p1.id && x.message.includes('90'))).toBe(true);
  });

  it('avisa si las evaluaciones no suman 100', () => {
    const { subject, p3, ctx } = setup();
    subject.grading.periods[p3.id].weight = 30; // 30 + 30 + 30
    const w = gradingWarnings(ctx([]));
    expect(w.some((x) => x.periodId === null && x.message.includes('90'))).toBe(true);
  });

  it('no avisa cuando todo suma 100', () => {
    const { p1, grade, ctx } = setup();
    expect(gradingWarnings(ctx([grade(p1.id, 'global', 5)]))).toEqual([]);
  });
});

describe('mínimos obligatorios', () => {
  it('limita la nota si no se alcanza el mínimo del examen global', () => {
    const { subject, p1, grade, ctx } = setup();
    subject.grading.periods[p1.id].categories[1].minGrade = 4;
    const items = [grade(p1.id, 'parciales', 10), grade(p1.id, 'global', 3), grade(p1.id, 'actividades', 10)];
    const ev = evalPeriod(ctx(items), p1.id);
    expect(ev.rawGrade).toBeCloseTo(6.5, 9);
    expect(ev.minFailed).toEqual(['Examen global']);
    expect(ev.grade).toBe(4); // aprobado 5 − 1
  });

  it('respeta la nota máxima configurada para ese caso', () => {
    const { subject, p1, grade, ctx } = setup();
    subject.grading.periods[p1.id].categories[1].minGrade = 4;
    subject.grading.failCap = 4.5;
    const items = [grade(p1.id, 'parciales', 10), grade(p1.id, 'global', 3), grade(p1.id, 'actividades', 10)];
    expect(evalPeriod(ctx(items), p1.id).grade).toBe(4.5);
  });

  it('mínimo exigido a cada nota por separado', () => {
    const { subject, p1, grade, ctx } = setup();
    Object.assign(subject.grading.periods[p1.id].categories[0], { minGrade: 4, minScope: 'each' });
    const items = [grade(p1.id, 'parciales', 3), grade(p1.id, 'parciales', 9), grade(p1.id, 'global', 9)];
    const ev = evalPeriod(ctx(items), p1.id);
    expect(ev.categories[0].average).toBe(6); // la media supera el mínimo…
    expect(ev.minFailed).toEqual(['Exámenes parciales']); // …pero una nota no
  });

  it('mínimo por evaluación para hacer media en el curso', () => {
    const { subject, p1, p2, p3, grade, ctx } = setup();
    subject.grading.minPeriodGrade = 4;
    const items = [grade(p1.id, 'global', 3), grade(p2.id, 'global', 9), grade(p3.id, 'global', 9)];
    const ev = evalCourse(ctx(items));
    expect(ev.minFailed).toEqual(['1.ª evaluación']);
    expect(ev.grade).toBe(4);
  });
});

describe('recuperaciones', () => {
  it('se queda con la mejor nota por defecto', () => {
    const { p1, grade, ctx } = setup();
    const original = grade(p1.id, 'global', 3);
    const items = [original, grade(p1.id, 'global', 6, { recovery: { target: 'item', itemId: original.id } })];
    const ev = evalPeriod(ctx(items), p1.id);
    expect(ev.categories[1].items).toHaveLength(1);
    expect(ev.categories[1].items[0].scaled).toBe(6);
    expect(ev.categories[1].items[0].original).toBe(3);
  });

  it('aplica el tope de la recuperación', () => {
    const { subject, p1, grade, ctx } = setup();
    subject.grading.recovery = { mode: 'replace', cap: 5 };
    const original = grade(p1.id, 'global', 3);
    const items = [original, grade(p1.id, 'global', 9, { recovery: { target: 'item', itemId: original.id } })];
    expect(evalPeriod(ctx(items), p1.id).grade).toBe(5);
  });

  it('hace la media entre original y recuperación', () => {
    const { subject, p1, grade, ctx } = setup();
    subject.grading.recovery = { mode: 'average', cap: null };
    const original = grade(p1.id, 'global', 3);
    const items = [original, grade(p1.id, 'global', 7, { recovery: { target: 'item', itemId: original.id } })];
    expect(evalPeriod(ctx(items), p1.id).grade).toBe(5);
  });

  it('una recuperación pendiente no cambia nada', () => {
    const { subject, p1, grade, ctx } = setup();
    subject.grading.recovery = { mode: 'replace', cap: null };
    const original = grade(p1.id, 'global', 3);
    const items = [original, grade(p1.id, 'global', null, { recovery: { target: 'item', itemId: original.id } })];
    expect(evalPeriod(ctx(items), p1.id).grade).toBe(3);
    // En el peor caso tampoco convierte el 3 en un 0 (el resto de categorías vacías sí valen 0).
    const worst = evalPeriod(ctx(items), p1.id, 'zero');
    expect(worst.categories[1].average).toBe(3);
    expect(worst.grade).toBe(1.5);
  });

  it('recuperación de una evaluación completa', () => {
    const { p1, grade, ctx } = setup();
    const items = [
      grade(p1.id, 'parciales', 3),
      grade(p1.id, 'global', 4),
      grade(p1.id, 'actividades', 4),
      grade(p1.id, null, 6.5, { recovery: { target: 'period', itemId: null } }),
    ];
    const ev = evalPeriod(ctx(items), p1.id);
    expect(ev.rawGrade).toBeCloseTo(3.7, 9);
    expect(ev.recoveryApplied).toBe(true);
    expect(ev.grade).toBe(6.5);
  });
});

describe('nota final del curso', () => {
  it('pondera las evaluaciones con sus porcentajes', () => {
    const { p1, p2, p3, grade, ctx } = setup();
    const items = [grade(p1.id, 'global', 6), grade(p2.id, 'global', 7), grade(p3.id, 'global', 9)];
    // 6·0,3 + 7·0,3 + 9·0,4 = 7,5
    expect(evalCourse(ctx(items)).grade).toBeCloseTo(7.5, 9);
  });

  it('las evaluaciones sin notas no cuentan como cero', () => {
    const { p1, p2, grade, ctx } = setup();
    const items = [grade(p1.id, 'global', 6), grade(p2.id, 'global', 8)];
    const s = summarizeCourse(ctx(items));
    expect(s.provisional).toBeCloseTo(7, 9);
    expect(s.definitive).toBeNull();
    // Peor caso: lo que falta de cada evaluación a cero.
    expect(s.min).toBeCloseTo(6 * 0.5 * 0.3 + 8 * 0.5 * 0.3, 9);
    // Mejor caso: lo que falta a la nota máxima → 8·0,3 + 9·0,3 + 10·0,4 = 9,1
    expect(s.max).toBeCloseTo(9.1, 9);
  });

  it('la evaluación final vacía no altera el máximo ni la media', () => {
    const { p1, grade, ctx } = setup();
    const s = summarizeCourse(ctx([grade(p1.id, 'global', 4)]));
    expect(s.provisional).toBe(4);
    expect(s.detail.finalApplied).toBe(false);
  });

  it('la evaluación final sustituye a la media solo si es mayor', () => {
    const { subject, p1, p2, p3, pf, grade, ctx } = setup();
    const base = [grade(p1.id, 'global', 3), grade(p2.id, 'global', 4), grade(p3.id, 'global', 4)];
    const better = [...base, grade(pf.id, 'final', 6)];
    expect(evalCourse(ctx(better)).grade).toBe(6);
    const worse = [...base, grade(pf.id, 'final', 2)];
    expect(evalCourse(ctx(worse)).grade).toBeCloseTo(3.7, 9);
    subject.grading.finalPeriodRule = 'replace';
    expect(evalCourse(ctx(worse)).grade).toBe(2);
  });

  it('evaluación final como una evaluación más con su peso', () => {
    const { subject, p1, p2, p3, pf, grade, ctx } = setup();
    subject.grading.finalPeriodRule = 'weighted';
    subject.grading.periods[p1.id].weight = 20;
    subject.grading.periods[p2.id].weight = 20;
    subject.grading.periods[p3.id].weight = 20;
    subject.grading.periods[pf.id].weight = 40;
    const items = [
      grade(p1.id, 'global', 5),
      grade(p2.id, 'global', 5),
      grade(p3.id, 'global', 5),
      grade(pf.id, 'final', 10),
    ];
    expect(evalCourse(ctx(items)).grade).toBeCloseTo(7, 9);
  });

  it('evaluación continua: cuenta la última evaluación', () => {
    const { subject, p1, p2, grade, ctx } = setup();
    subject.grading.finalMode = 'continuous_last';
    const items = [grade(p1.id, 'global', 3), grade(p2.id, 'global', 7)];
    expect(evalCourse(ctx(items)).grade).toBe(7);
  });

  it('evaluación continua: aprobar recupera las anteriores suspensas', () => {
    const { subject, p1, p2, p3, grade, ctx } = setup();
    subject.grading.finalMode = 'continuous_recover';
    const items = [grade(p1.id, 'global', 2), grade(p2.id, 'global', 4), grade(p3.id, 'global', 7)];
    // Las dos primeras pasan a 5: 5·0,3 + 5·0,3 + 7·0,4 = 5,8
    const ev = evalCourse(ctx(items));
    expect(ev.grade).toBeCloseTo(5.8, 9);
    expect(ev.periods.filter((p) => p.adjusted)).toHaveLength(2);
  });

  it('puede redondear las evaluaciones antes de la nota final', () => {
    const { course, p1, p2, p3, grade, ctx } = setup();
    course.rounding = { mode: 'half_up', decimals: 0, roundPeriods: true };
    const items = [grade(p1.id, 'global', 6.5), grade(p2.id, 'global', 6.4), grade(p3.id, 'global', 8)];
    // 7·0,3 + 6·0,3 + 8·0,4 = 7,1
    expect(evalCourse(ctx(items)).grade).toBeCloseTo(7.1, 9);
  });
});

describe('redondeo', () => {
  it('aplica cada método', () => {
    const r = (mode: 'none' | 'half_up' | 'half_even' | 'floor' | 'ceil', decimals: 0 | 1 | 2) => ({
      mode,
      decimals,
      roundPeriods: false,
    });
    expect(applyRounding(4.5, r('half_up', 0))).toBe(5);
    expect(applyRounding(4.49, r('half_up', 0))).toBe(4);
    expect(applyRounding(4.5, r('half_even', 0))).toBe(4);
    expect(applyRounding(5.5, r('half_even', 0))).toBe(6);
    expect(applyRounding(4.99, r('floor', 0))).toBe(4);
    expect(applyRounding(4.01, r('ceil', 0))).toBe(5);
    expect(applyRounding(8.245, r('half_up', 2))).toBe(8.25);
    expect(applyRounding(8.2, r('half_up', 2))).toBe(8.2);
    expect(applyRounding(8.25, r('half_up', 1))).toBe(8.3);
    expect(applyRounding(7.123456, r('none', 2))).toBe(7.123456);
    // Sin errores de coma flotante: 1,005 · 100 = 100,49999… en binario.
    expect(applyRounding(1.005, r('half_up', 2))).toBe(1.01);
    expect(applyRounding(8.2, r('floor', 1))).toBe(8.2);
  });
});

describe('simulador', () => {
  it('¿qué necesito en el global para aprobar?', () => {
    const { p1, grade, ctx } = setup();
    const items = [
      grade(p1.id, 'parciales', 4),
      grade(p1.id, 'parciales', 5),
      grade(p1.id, 'global', null),
      grade(p1.id, 'actividades', 6),
    ];
    // 4,5·0,3 + x·0,5 + 6·0,2 = 5 → x = 4,9
    const r = requiredScore(ctx(items), { type: 'period', periodId: p1.id }, 5);
    expect(r.status).toBe('reachable');
    expect(r.needed).toBeCloseTo(4.9, 2);
    expect(r.unknowns).toBe(1);
  });

  it('¿qué necesito para un 8 de media?', () => {
    const { p1, grade, ctx } = setup();
    const items = [grade(p1.id, 'parciales', 7), grade(p1.id, 'parciales', 9), grade(p1.id, 'actividades', 9)];
    // 2,4 + 0,5x + 1,8 = 8 → x = 7,6 (la categoría «global» está vacía)
    const r = requiredScore(ctx(items), { type: 'period', periodId: p1.id }, 8);
    expect(r.status).toBe('reachable');
    expect(r.needed).toBeCloseTo(7.6, 2);
  });

  it('detecta un objetivo matemáticamente imposible', () => {
    const { p1, grade, ctx } = setup();
    const items = [grade(p1.id, 'parciales', 2), grade(p1.id, 'global', 3), grade(p1.id, 'actividades', null)];
    // Máximo: 0,6 + 1,5 + 2 = 4,1
    const r = requiredScore(ctx(items), { type: 'period', periodId: p1.id }, 5);
    expect(r.status).toBe('impossible');
    expect(r.max).toBeCloseTo(4.1, 9);
    expect(r.needed).toBeNull();
  });

  it('detecta un objetivo ya asegurado', () => {
    const { p1, grade, ctx } = setup();
    const items = [grade(p1.id, 'parciales', 10), grade(p1.id, 'global', 10), grade(p1.id, 'actividades', null)];
    const r = requiredScore(ctx(items), { type: 'period', periodId: p1.id }, 5);
    expect(r.status).toBe('secured');
    expect(r.min).toBeCloseTo(8, 9);
  });

  it('indica cuando no queda nada pendiente', () => {
    const { p1, grade, ctx } = setup();
    const items = [grade(p1.id, 'parciales', 7), grade(p1.id, 'global', 8), grade(p1.id, 'actividades', 9)];
    expect(requiredScore(ctx(items), { type: 'period', periodId: p1.id }, 9).status).toBe('no_pending');
  });

  it('las notas hipotéticas no modifican las reales', () => {
    const { p1, grade, ctx } = setup();
    const pending = grade(p1.id, 'global', null);
    const items = [grade(p1.id, 'parciales', 6), pending, grade(p1.id, 'actividades', 8)];
    const snapshot = JSON.stringify(items);
    const withNine = summarizePeriod(ctx(items), p1.id, { itemScores: { [pending.id]: 9 } });
    // 1,8 + 4,5 + 1,6 = 7,9
    expect(withNine.provisional).toBeCloseTo(7.9, 9);
    expect(withNine.complete).toBe(true);
    expect(JSON.stringify(items)).toBe(snapshot);
    expect(summarizePeriod(ctx(items), p1.id).provisional).toBeCloseTo((6 * 30 + 8 * 20) / 50, 9);
  });

  it('fijando una hipótesis calcula lo necesario en el resto', () => {
    const { p1, grade, ctx } = setup();
    const p2nd = grade(p1.id, 'parciales', null);
    const items = [grade(p1.id, 'parciales', 6), p2nd, grade(p1.id, 'global', null), grade(p1.id, 'actividades', 7)];
    // Con un 8 en el segundo parcial: 7·0,3 + 0,5x + 1,4 = 7 → x = 7
    const r = requiredScore(ctx(items), { type: 'period', periodId: p1.id }, 7, { itemScores: { [p2nd.id]: 8 } });
    expect(r.status).toBe('reachable');
    expect(r.needed).toBeCloseTo(7, 2);
    expect(r.unknowns).toBe(1);
  });

  it('respeta el mínimo obligatorio al calcular lo necesario', () => {
    const { subject, p1, grade, ctx } = setup();
    subject.grading.periods[p1.id].categories[1].minGrade = 4;
    const items = [grade(p1.id, 'parciales', 10), grade(p1.id, 'global', null), grade(p1.id, 'actividades', 10)];
    // Sin mínimo bastaría un 0 (3 + 2 = 5), pero el global exige un 4.
    const r = requiredScore(ctx(items), { type: 'period', periodId: p1.id }, 5);
    expect(r.status).toBe('reachable');
    expect(r.needed).toBeCloseTo(4, 2);
  });

  it('calcula la nota necesaria en lo que queda de curso', () => {
    const { p1, p2, grade, ctx } = setup();
    const items = [
      grade(p1.id, 'parciales', 5),
      grade(p1.id, 'global', 5),
      grade(p1.id, 'actividades', 5),
      grade(p2.id, 'parciales', 6),
      grade(p2.id, 'global', 6),
      grade(p2.id, 'actividades', 6),
    ];
    // 5·0,3 + 6·0,3 + x·0,4 = 7 → x = 9,25
    const r = requiredScore(ctx(items), { type: 'course' }, 7);
    expect(r.status).toBe('reachable');
    expect(r.needed).toBeCloseTo(9.25, 2);
    expect(r.max).toBeCloseTo(1.5 + 1.8 + 4, 9);
    const impossible = requiredScore(ctx(items), { type: 'course' }, 8);
    expect(impossible.status).toBe('impossible');
  });

  it('usa la nota redondeada para decidir si se alcanza el objetivo', () => {
    const { course, p1, grade, ctx } = setup();
    course.rounding = { mode: 'half_up', decimals: 0, roundPeriods: false };
    const items = [grade(p1.id, 'parciales', 4), grade(p1.id, 'global', null), grade(p1.id, 'actividades', 4)];
    // Con redondeo al entero basta un 4,5: 1,2 + 0,5x + 0,8 ≥ 4,5 → x = 5
    const r = requiredScore(ctx(items), { type: 'period', periodId: p1.id }, 5);
    expect(r.needed).toBeCloseTo(5, 2);
  });
});

describe('media de todas las asignaturas', () => {
  it('hace la media simple o ponderada por créditos', () => {
    const { course, subject, p1, grade } = setup();
    const other: Subject = newSubject(course, { id: 's2', name: 'Física' });
    other.grading.periods = JSON.parse(JSON.stringify(subject.grading.periods));
    const items = [grade(p1.id, 'global', 8), { ...grade(p1.id, 'global', 6), subjectId: 's2' }];
    const simple = overallAverage(course, [subject, other], items);
    expect(simple.average).toBe(7);
    expect(simple.weightedByCredits).toBe(false);
    subject.credits = 9;
    other.credits = 3;
    const weighted = overallAverage(course, [subject, other], items);
    expect(weighted.weightedByCredits).toBe(true);
    expect(weighted.average).toBeCloseTo(7.5, 9);
  });

  it('ignora las asignaturas sin notas', () => {
    const { course, subject, p1, grade } = setup();
    const other: Subject = newSubject(course, { id: 's2', name: 'Física' });
    const avg = overallAverage(course, [subject, other], [grade(p1.id, 'global', 8)]);
    expect(avg.average).toBe(8);
    expect(avg.count).toBe(1);
  });
});
