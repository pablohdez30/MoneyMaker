/**
 * Motor de cálculo de notas.
 *
 * Reglas principales:
 *  - Una nota pendiente (`score === null`) NO cuenta como cero: simplemente no
 *    entra en la media provisional. La nota solo es «definitiva» cuando no
 *    queda nada pendiente.
 *  - El peso de una categoría se aplica UNA sola vez. Los porcentajes
 *    individuales de las notas reparten ese peso dentro de la categoría (se
 *    normalizan), de modo que nunca se cuenta dos veces.
 *  - Si los porcentajes no suman 100 el cálculo se normaliza igualmente, y
 *    `gradingWarnings` avisa del descuadre.
 *
 * Toda la aritmética trabaja en la escala del curso (p. ej. 0–10). Cada nota
 * se convierte desde su propia nota máxima (un 35 sobre 50 es un 7 sobre 10).
 */
import { tidy } from './format';
import type {
  Course,
  GradeCategory,
  GradeItem,
  ID,
  PeriodConfig,
  RoundingConfig,
  Subject,
} from '@/types';

export interface GradeContext {
  course: Course;
  subject: Subject;
  /** Notas de la asignatura (se filtran por si acaso). */
  items: GradeItem[];
}

/**
 * Cómo tratar lo que aún no tiene nota:
 *  - `exclude`: no cuenta (media provisional);
 *  - `zero` / `max`: peor y mejor caso;
 *  - número: todas las pendientes obtienen esa nota (en la escala del curso).
 */
export type Fill = 'exclude' | 'zero' | 'max' | number;

/** Notas hipotéticas del simulador. Nunca modifican las calificaciones reales. */
export interface Simulation {
  /** Nota hipotética por id de nota, sobre la nota máxima de esa nota. */
  itemScores?: Record<ID, number>;
  /** Media hipotética de una categoría aún sin notas (clave `periodo:categoría`, escala del curso). */
  categoryScores?: Record<string, number>;
  /** Notas hipotéticas adicionales (exámenes que aún no existen). */
  extraItems?: GradeItem[];
}

export interface ItemEval {
  item: GradeItem;
  /** Nota en la escala del curso tras aplicar recuperaciones (null si no cuenta). */
  scaled: number | null;
  /** Nota original en la escala del curso, antes de recuperaciones. */
  original: number | null;
  pending: boolean;
  hypothetical: boolean;
  recovered: boolean;
  /** Porcentaje de la nota de la evaluación que representa esta nota. */
  effectivePct: number;
}

export interface CategoryEval {
  category: GradeCategory;
  items: ItemEval[];
  average: number | null;
  /** Entra en el cálculo de la evaluación. */
  counted: boolean;
  /** Peso normalizado sobre el total de categorías (0–100). */
  share: number;
  /** Puntos que aporta a la nota de la evaluación (media × peso). */
  contribution: number | null;
  gradedCount: number;
  pendingCount: number;
  minFailed: boolean;
}

export interface PeriodEval {
  periodId: ID;
  grade: number | null;
  /** Nota antes de aplicar mínimos obligatorios y recuperaciones de evaluación. */
  rawGrade: number | null;
  categories: CategoryEval[];
  /** Categorías cuyo mínimo obligatorio no se alcanza. */
  minFailed: string[];
  recoveryApplied: boolean;
  /** Recuperaciones de la evaluación completa. */
  recoveries: ItemEval[];
  hasItems: boolean;
}

export interface PeriodSummary {
  periodId: ID;
  config: PeriodConfig;
  /** Media de lo ya calificado (lo pendiente no cuenta). */
  provisional: number | null;
  /** Igual que la provisional, pero solo cuando no queda nada pendiente. */
  definitive: number | null;
  complete: boolean;
  /** Nota si todo lo pendiente fuese un cero / la nota máxima. */
  min: number | null;
  max: number | null;
  /** Porcentaje de la evaluación que ya está calificado (0–100). */
  gradedPct: number;
  pendingCount: number;
  detail: PeriodEval;
}

export interface CourseEval {
  grade: number | null;
  /** Nota de cada evaluación usada en el cálculo (tras evaluación continua). */
  periods: { periodId: ID; grade: number | null; counted: boolean; weight: number; adjusted: boolean }[];
  minFailed: string[];
  finalApplied: boolean;
}

export interface CourseSummary {
  provisional: number | null;
  definitive: number | null;
  complete: boolean;
  min: number | null;
  max: number | null;
  gradedPct: number;
  periods: PeriodSummary[];
  detail: CourseEval;
}

export interface GradeWarning {
  periodId: ID | null;
  categoryId: ID | null;
  message: string;
}

/* ───────────────────────────── Redondeo ───────────────────────────── */

export function applyRounding(n: number, r: RoundingConfig): number {
  if (!Number.isFinite(n)) return n;
  if (r.mode === 'none') return tidy(n);
  const f = Math.pow(10, r.decimals);
  const v = tidy(n * f);
  let out: number;
  switch (r.mode) {
    case 'floor':
      out = Math.floor(v + 1e-9);
      break;
    case 'ceil':
      out = Math.ceil(v - 1e-9);
      break;
    case 'half_even': {
      const fl = Math.floor(v);
      const diff = v - fl;
      if (Math.abs(diff - 0.5) < 1e-9) out = fl % 2 === 0 ? fl : fl + 1;
      else out = Math.round(v);
      break;
    }
    default:
      out = Math.floor(v + 0.5 + 1e-9);
  }
  return out / f;
}

export function roundGrade(n: number | null, course: Course): number | null {
  return n === null ? null : applyRounding(n, course.rounding);
}

/** Nota máxima que se obtiene cuando no se cumple un mínimo obligatorio. */
export function failCapOf(ctx: GradeContext): number {
  const { course, subject } = ctx;
  return subject.grading.failCap ?? Math.max(0, course.passMark - course.scaleMax / 10);
}

/* ───────────────────────────── Evaluación ───────────────────────────── */

function fillValue(fill: Fill, scaleMax: number): number | null {
  if (fill === 'exclude') return null;
  if (fill === 'zero') return 0;
  if (fill === 'max') return scaleMax;
  return fill;
}

function toScale(score: number, maxScore: number, scaleMax: number): number {
  const max = maxScore > 0 ? maxScore : scaleMax;
  return Math.max(0, (score / max) * scaleMax);
}

function combineRecovery(original: number | null, recovery: number, ctx: GradeContext): number {
  const { mode, cap } = ctx.subject.grading.recovery;
  const capped = cap !== null ? Math.min(recovery, cap) : recovery;
  if (original === null) return capped;
  if (mode === 'replace') return capped;
  if (mode === 'average') return (original + capped) / 2;
  return Math.max(original, capped);
}

function periodItems(ctx: GradeContext, periodId: ID, sim?: Simulation): { item: GradeItem; hypothetical: boolean }[] {
  const real = ctx.items
    .filter((g) => g.subjectId === ctx.subject.id && g.periodId === periodId)
    .map((item) => ({ item, hypothetical: false }));
  const extra = (sim?.extraItems ?? [])
    .filter((g) => g.periodId === periodId)
    .map((item) => ({ item, hypothetical: true }));
  return [...real, ...extra].sort(
    (a, b) => (a.item.date ?? '9999').localeCompare(b.item.date ?? '9999') || a.item.createdAt - b.item.createdAt,
  );
}

/** Calcula la nota de una evaluación con el tratamiento de pendientes indicado. */
export function evalPeriod(ctx: GradeContext, periodId: ID, fill: Fill = 'exclude', sim?: Simulation): PeriodEval {
  const { course } = ctx;
  const scaleMax = course.scaleMax;
  const config = ctx.subject.grading.periods[periodId] ?? { weight: 0, categories: [] };
  const all = periodItems(ctx, periodId, sim);
  const filled = fillValue(fill, scaleMax);

  /** Resuelve la nota de un elemento en la escala del curso (null = no cuenta). */
  const resolve = (item: GradeItem, isRecovery: boolean): { value: number | null; pending: boolean; hypo: boolean } => {
    const simScore = sim?.itemScores?.[item.id];
    if (simScore !== undefined && Number.isFinite(simScore)) {
      return { value: toScale(simScore, item.maxScore, scaleMax), pending: item.score === null, hypo: true };
    }
    if (item.score !== null) return { value: toScale(item.score, item.maxScore, scaleMax), pending: false, hypo: false };
    // Pendiente. Una recuperación pendiente no perjudica: solo cuenta en los escenarios optimistas.
    if (isRecovery && (fill === 'zero' || fill === 'exclude')) return { value: null, pending: true, hypo: false };
    return { value: filled, pending: true, hypo: false };
  };

  const itemRecoveries = new Map<ID, GradeItem[]>();
  const periodRecoveries: { item: GradeItem; hypothetical: boolean }[] = [];
  const normal: { item: GradeItem; hypothetical: boolean }[] = [];
  for (const entry of all) {
    const rec = entry.item.recovery;
    if (rec?.target === 'period') periodRecoveries.push(entry);
    else if (rec?.target === 'item' && rec.itemId) {
      const list = itemRecoveries.get(rec.itemId) ?? [];
      list.push(entry.item);
      itemRecoveries.set(rec.itemId, list);
    } else normal.push(entry);
  }

  const weighted = config.categories.filter((c) => c.weight > 0);
  const totalWeight = weighted.reduce((t, c) => t + c.weight, 0);
  const categories: CategoryEval[] = [];
  const minFailed: string[] = [];
  let acc = 0;
  let accWeight = 0;

  for (const category of config.categories) {
    const share = category.weight > 0 && totalWeight > 0 ? (category.weight / totalWeight) * 100 : 0;
    const entries = normal.filter((e) => e.item.categoryId === category.id);
    const customSum = entries.reduce((t, e) => t + Math.max(0, e.item.weight ?? 0), 0);
    const useCustom = category.itemWeighting === 'custom' && customSum > 0;

    const items: ItemEval[] = entries.map(({ item, hypothetical }) => {
      const base = resolve(item, false);
      let scaled = base.value;
      let recovered = false;
      for (const rec of itemRecoveries.get(item.id) ?? []) {
        const r = resolve(rec, true);
        if (r.value === null) continue;
        scaled = combineRecovery(scaled, r.value, ctx);
        recovered = true;
      }
      const within = useCustom
        ? Math.max(0, item.weight ?? 0) / customSum
        : entries.length > 0
          ? 1 / entries.length
          : 0;
      return {
        item,
        scaled,
        original: base.value,
        pending: item.score === null,
        hypothetical: hypothetical || base.hypo,
        recovered,
        effectivePct: share * within,
      };
    });

    const counting = items.filter((i) => i.scaled !== null);
    let average: number | null = null;
    if (counting.length > 0) {
      if (useCustom) {
        const w = counting.reduce((t, i) => t + Math.max(0, i.item.weight ?? 0), 0);
        average =
          w > 0
            ? counting.reduce((t, i) => t + (i.scaled as number) * Math.max(0, i.item.weight ?? 0), 0) / w
            : counting.reduce((t, i) => t + (i.scaled as number), 0) / counting.length;
      } else {
        average = counting.reduce((t, i) => t + (i.scaled as number), 0) / counting.length;
      }
    } else if (entries.length === 0) {
      // Categoría todavía sin notas: valor hipotético o el del escenario.
      const simAvg = sim?.categoryScores?.[`${periodId}:${category.id}`];
      average = simAvg !== undefined && Number.isFinite(simAvg) ? simAvg : filled;
    }

    const counted = average !== null && category.weight > 0;
    let failed = false;
    if (counted && category.minGrade !== null) {
      failed =
        category.minScope === 'each' && counting.length > 0
          ? counting.some((i) => (i.scaled as number) < category.minGrade! - 1e-9)
          : (average as number) < category.minGrade - 1e-9;
      if (failed) minFailed.push(category.name);
    }
    if (counted) {
      acc += (average as number) * category.weight;
      accWeight += category.weight;
    }
    categories.push({
      category,
      items,
      average: average === null ? null : tidy(average),
      counted,
      share,
      contribution: counted ? tidy(((average as number) * share) / 100) : null,
      gradedCount: items.filter((i) => !i.pending).length,
      pendingCount: items.filter((i) => i.pending).length,
      minFailed: failed,
    });
  }

  const rawGrade = accWeight > 0 ? tidy(acc / accWeight) : null;
  let grade = rawGrade;
  if (grade !== null && minFailed.length > 0) grade = Math.min(grade, failCapOf(ctx));

  const recoveries: ItemEval[] = [];
  let recoveryApplied = false;
  for (const { item, hypothetical } of periodRecoveries) {
    const r = resolve(item, true);
    recoveries.push({
      item,
      scaled: r.value,
      original: r.value,
      pending: item.score === null,
      hypothetical: hypothetical || r.hypo,
      recovered: false,
      effectivePct: 0,
    });
    if (r.value === null) continue;
    grade = combineRecovery(grade, r.value, ctx);
    recoveryApplied = true;
  }

  return {
    periodId,
    grade: grade === null ? null : tidy(grade),
    rawGrade,
    categories,
    minFailed,
    recoveryApplied,
    recoveries,
    hasItems: all.length > 0,
  };
}

/** Resumen de una evaluación: provisional, definitiva, mínimo y máximo alcanzables. */
export function summarizePeriod(ctx: GradeContext, periodId: ID, sim?: Simulation): PeriodSummary {
  const config = ctx.subject.grading.periods[periodId] ?? { weight: 0, categories: [] };
  const detail = evalPeriod(ctx, periodId, 'exclude', sim);
  const weighted = detail.categories.filter((c) => c.category.weight > 0);
  let pendingCount = 0;
  let gradedPct = 0;
  let complete = weighted.length > 0;
  for (const c of weighted) {
    const pending = c.items.filter((i) => i.scaled === null);
    pendingCount += pending.length;
    if (c.items.length === 0) {
      if (c.average === null) {
        complete = false;
        pendingCount += 1;
      } else {
        gradedPct += c.share;
      }
      continue;
    }
    if (pending.length > 0) complete = false;
    gradedPct += c.items.filter((i) => i.scaled !== null).reduce((t, i) => t + i.effectivePct, 0);
  }
  const provisional = detail.grade;
  const min = weighted.length > 0 ? evalPeriod(ctx, periodId, 'zero', sim).grade : null;
  const max = weighted.length > 0 ? evalPeriod(ctx, periodId, 'max', sim).grade : null;
  return {
    periodId,
    config,
    provisional,
    definitive: complete ? provisional : null,
    complete,
    min,
    max,
    gradedPct: tidy(Math.min(100, gradedPct)),
    pendingCount,
    detail,
  };
}

/* ───────────────────────────── Curso ───────────────────────────── */

/** ¿La «Evaluación final» actúa como nota que sustituye a la media (y no como una evaluación más)? */
function isReplacingFinal(ctx: GradeContext, periodId: ID): boolean {
  const period = ctx.course.periods.find((p) => p.id === periodId);
  return period?.kind === 'final' && ctx.subject.grading.finalPeriodRule !== 'weighted';
}

/** Calcula la nota final del curso de la asignatura. */
export function evalCourse(ctx: GradeContext, fill: Fill = 'exclude', sim?: Simulation): CourseEval {
  const { course, subject } = ctx;
  const g = subject.grading;
  const rows: CourseEval['periods'] = [];
  let finalGrade: number | null = null;
  let hasFinal = false;

  for (const period of course.periods) {
    const cfg = g.periods[period.id];
    if (!cfg) continue;
    const ev = evalPeriod(ctx, period.id, fill, sim);
    if (isReplacingFinal(ctx, period.id)) {
      // La evaluación final solo interviene si el usuario ha puesto alguna nota en ella.
      if (ev.hasItems && ev.grade !== null) {
        finalGrade = course.rounding.roundPeriods ? applyRounding(ev.grade, course.rounding) : ev.grade;
        hasFinal = true;
      }
      continue;
    }
    if (cfg.weight <= 0) continue;
    const grade = ev.grade === null ? null : course.rounding.roundPeriods ? applyRounding(ev.grade, course.rounding) : ev.grade;
    rows.push({ periodId: period.id, grade, counted: grade !== null, weight: cfg.weight, adjusted: false });
  }

  const counted = rows.filter((r) => r.grade !== null);
  let grade: number | null = null;
  const minFailed: string[] = [];

  if (counted.length > 0) {
    if (g.finalMode === 'continuous_recover') {
      // Aprobar una evaluación posterior recupera las anteriores suspensas.
      for (let i = 0; i < counted.length; i++) {
        const current = counted[i];
        if ((current.grade as number) >= course.passMark) continue;
        if (counted.slice(i + 1).some((later) => (later.grade as number) >= course.passMark)) {
          current.grade = course.passMark;
          current.adjusted = true;
        }
      }
    }
    if (g.finalMode === 'continuous_last') {
      grade = counted[counted.length - 1].grade;
    } else {
      const w = counted.reduce((t, r) => t + r.weight, 0);
      grade = counted.reduce((t, r) => t + (r.grade as number) * r.weight, 0) / w;
    }
    if (g.minPeriodGrade !== null && g.finalMode !== 'continuous_last') {
      for (const r of counted) {
        if ((r.grade as number) < g.minPeriodGrade - 1e-9) {
          minFailed.push(course.periods.find((p) => p.id === r.periodId)?.name ?? 'Evaluación');
        }
      }
      if (minFailed.length > 0 && grade !== null) grade = Math.min(grade, failCapOf(ctx));
    }
  }

  let finalApplied = false;
  if (hasFinal && finalGrade !== null) {
    if (grade === null || g.finalPeriodRule === 'replace') {
      grade = finalGrade;
      finalApplied = true;
    } else if (finalGrade > grade) {
      grade = finalGrade;
      finalApplied = true;
    }
  }

  return { grade: grade === null ? null : tidy(grade), periods: rows, minFailed, finalApplied };
}

export function summarizeCourse(ctx: GradeContext, sim?: Simulation): CourseSummary {
  const { course, subject } = ctx;
  const periods = course.periods
    .filter((p) => subject.grading.periods[p.id])
    .map((p) => summarizePeriod(ctx, p.id, sim));
  const detail = evalCourse(ctx, 'exclude', sim);

  const weightedPeriods = periods.filter(
    (p) => p.config.weight > 0 && !isReplacingFinal(ctx, p.periodId) && p.config.categories.some((c) => c.weight > 0),
  );
  const total = weightedPeriods.reduce((t, p) => t + p.config.weight, 0);
  const complete = weightedPeriods.length > 0 && weightedPeriods.every((p) => p.complete);
  const gradedPct = total > 0 ? weightedPeriods.reduce((t, p) => t + (p.gradedPct * p.config.weight) / total, 0) : 0;
  const hasWeights = weightedPeriods.length > 0;

  return {
    provisional: detail.grade,
    definitive: complete ? detail.grade : null,
    complete,
    min: hasWeights ? evalCourse(ctx, 'zero', sim).grade : null,
    max: hasWeights ? evalCourse(ctx, 'max', sim).grade : null,
    gradedPct: tidy(Math.min(100, gradedPct)),
    periods,
    detail,
  };
}

/* ───────────────────────────── Avisos ───────────────────────────── */

const near = (a: number, b: number) => Math.abs(a - b) < 0.05;
const pct = (n: number) => String(Math.round(n * 100) / 100).replace('.', ',');

/** Avisos de configuración: porcentajes que no suman 100, notas sin categoría… */
export function gradingWarnings(ctx: GradeContext): GradeWarning[] {
  const { course, subject } = ctx;
  const out: GradeWarning[] = [];
  const g = subject.grading;

  if (g.finalMode !== 'continuous_last') {
    const weights = course.periods
      .filter((p) => g.periods[p.id] && !isReplacingFinal(ctx, p.id))
      .map((p) => g.periods[p.id].weight)
      .filter((w) => w > 0);
    const total = weights.reduce((t, w) => t + w, 0);
    if (weights.length > 0 && !near(total, 100)) {
      out.push({
        periodId: null,
        categoryId: null,
        message: `Los porcentajes de las evaluaciones suman ${pct(total)} % en lugar de 100 %. Se están normalizando.`,
      });
    }
  }

  for (const period of course.periods) {
    const cfg = g.periods[period.id];
    if (!cfg) continue;
    const items = ctx.items.filter((i) => i.subjectId === subject.id && i.periodId === period.id);
    const relevant = cfg.weight > 0 || items.length > 0;
    if (!relevant) continue;
    const total = cfg.categories.reduce((t, c) => t + Math.max(0, c.weight), 0);
    if (cfg.categories.length === 0) {
      if (items.length > 0) {
        out.push({ periodId: period.id, categoryId: null, message: `${period.name}: no hay categorías de evaluación definidas.` });
      }
    } else if (!near(total, 100)) {
      out.push({
        periodId: period.id,
        categoryId: null,
        message: `${period.name}: los porcentajes de las categorías suman ${pct(total)} % en lugar de 100 %. Se están normalizando.`,
      });
    }
    for (const c of cfg.categories) {
      if (c.itemWeighting !== 'custom') continue;
      const own = items.filter((i) => i.categoryId === c.id && !i.recovery);
      if (own.length === 0) continue;
      const sumW = own.reduce((t, i) => t + Math.max(0, i.weight ?? 0), 0);
      if (!near(sumW, 100)) {
        out.push({
          periodId: period.id,
          categoryId: c.id,
          message: `${period.name} · ${c.name}: los porcentajes individuales suman ${pct(sumW)} % en lugar de 100 %. Se están normalizando dentro de la categoría.`,
        });
      }
    }
    const ids = new Set(cfg.categories.map((c) => c.id));
    const orphans = items.filter((i) => !i.recovery && (!i.categoryId || !ids.has(i.categoryId)));
    if (orphans.length > 0) {
      out.push({
        periodId: period.id,
        categoryId: null,
        message: `${period.name}: ${orphans.length === 1 ? 'hay 1 nota' : `hay ${orphans.length} notas`} sin categoría que no se están contando.`,
      });
    }
  }
  return out;
}

/* ───────────────────────────── Simulador ───────────────────────────── */

export type SimScope = { type: 'period'; periodId: ID } | { type: 'course' };

export interface RequiredResult {
  /**
   * `reachable`: se puede conseguir sacando `needed` en todo lo pendiente.
   * `secured`: ya está garantizado aunque lo pendiente sea un cero.
   * `impossible`: ni con la nota máxima en todo lo pendiente.
   * `no_pending`: no queda nada por calificar.
   */
  status: 'reachable' | 'secured' | 'impossible' | 'no_pending';
  /** Nota necesaria en lo pendiente, en la escala del curso. */
  needed: number | null;
  /** Nota con todo lo pendiente a cero / a la nota máxima. */
  min: number | null;
  max: number | null;
  /** Nota actual (provisional) con las hipótesis aplicadas. */
  current: number | null;
  target: number;
  unknowns: number;
}

function scopeGrade(ctx: GradeContext, scope: SimScope, fill: Fill, sim?: Simulation): number | null {
  const raw = scope.type === 'period' ? evalPeriod(ctx, scope.periodId, fill, sim).grade : evalCourse(ctx, fill, sim).grade;
  // Se compara con la nota oficial (redondeada), que es la que decide el aprobado.
  return raw === null ? null : applyRounding(raw, ctx.course.rounding);
}

/** Nº de cosas aún sin nota (notas pendientes y categorías vacías) en el ámbito indicado. */
export function countUnknowns(ctx: GradeContext, scope: SimScope, sim?: Simulation): number {
  const periodIds =
    scope.type === 'period'
      ? [scope.periodId]
      : ctx.course.periods
          .filter((p) => {
            const cfg = ctx.subject.grading.periods[p.id];
            if (!cfg) return false;
            if (isReplacingFinal(ctx, p.id)) return periodItems(ctx, p.id, sim).length > 0;
            return cfg.weight > 0;
          })
          .map((p) => p.id);
  let n = 0;
  for (const pid of periodIds) {
    const ev = evalPeriod(ctx, pid, 'exclude', sim);
    for (const c of ev.categories) {
      if (c.category.weight <= 0) continue;
      if (c.items.length === 0) n += c.average === null ? 1 : 0;
      else n += c.items.filter((i) => i.scaled === null).length;
    }
    n += ev.recoveries.filter((r) => r.scaled === null).length;
  }
  return n;
}

/**
 * ¿Qué nota necesito en lo que queda para llegar a `target`?
 * Como la nota final nunca baja al subir una nota pendiente, se resuelve por
 * bisección sobre el propio motor de cálculo: así respeta mínimos,
 * recuperaciones, evaluación continua y redondeo sin fórmulas aparte.
 */
export function requiredScore(ctx: GradeContext, scope: SimScope, target: number, sim?: Simulation): RequiredResult {
  const scaleMax = ctx.course.scaleMax;
  const unknowns = countUnknowns(ctx, scope, sim);
  const current = scopeGrade(ctx, scope, 'exclude', sim);
  const min = scopeGrade(ctx, scope, 'zero', sim);
  const max = scopeGrade(ctx, scope, 'max', sim);
  const base = { min, max, current, target, unknowns };

  if (unknowns === 0) {
    return { ...base, status: 'no_pending', needed: null };
  }
  if (min !== null && min >= target - 1e-9) return { ...base, status: 'secured', needed: 0 };
  if (max === null || max < target - 1e-9) return { ...base, status: 'impossible', needed: null };

  let lo = 0;
  let hi = scaleMax;
  for (let i = 0; i < 50; i++) {
    const mid = (lo + hi) / 2;
    const g = scopeGrade(ctx, scope, mid, sim);
    if (g !== null && g >= target - 1e-9) hi = mid;
    else lo = mid;
  }
  // Redondeamos hacia arriba a la centésima y comprobamos que realmente alcanza.
  let needed = Math.ceil(tidy(hi) * 100 - 1e-6) / 100;
  const check = scopeGrade(ctx, scope, needed, sim);
  if (check === null || check < target - 1e-9) needed = Math.min(scaleMax, needed + 0.01);
  return { ...base, status: 'reachable', needed: tidy(Math.min(scaleMax, needed)) };
}

/* ───────────────────────────── Media global ───────────────────────────── */

export interface OverallAverage {
  average: number | null;
  /** Asignaturas con alguna nota. */
  count: number;
  weightedByCredits: boolean;
  bySubject: { subjectId: ID; grade: number | null; rounded: number | null; definitive: boolean }[];
}

/** Media de todas las asignaturas del curso (ponderada por créditos si todas los tienen). */
export function overallAverage(course: Course, subjects: Subject[], grades: GradeItem[]): OverallAverage {
  const bySubject: OverallAverage['bySubject'] = [];
  const graded: { grade: number; credits: number | null }[] = [];
  for (const subject of subjects) {
    if (subject.courseId !== course.id || subject.archived) continue;
    const ctx: GradeContext = { course, subject, items: grades.filter((g) => g.subjectId === subject.id) };
    const summary = summarizeCourse(ctx);
    const rounded = roundGrade(summary.provisional, course);
    bySubject.push({ subjectId: subject.id, grade: summary.provisional, rounded, definitive: summary.complete });
    if (rounded !== null) graded.push({ grade: rounded, credits: subject.credits });
  }
  if (graded.length === 0) return { average: null, count: 0, weightedByCredits: false, bySubject };
  const useCredits = graded.every((g) => g.credits !== null && g.credits > 0);
  const totalW = useCredits ? graded.reduce((t, g) => t + (g.credits as number), 0) : graded.length;
  const avg = graded.reduce((t, g) => t + g.grade * (useCredits ? (g.credits as number) : 1), 0) / totalW;
  return { average: tidy(avg), count: graded.length, weightedByCredits: useCredits, bySubject };
}

/** Contexto de notas de una asignatura a partir del estado global. */
export function gradeContext(course: Course, subject: Subject, grades: GradeItem[]): GradeContext {
  return { course, subject, items: grades.filter((g) => g.subjectId === subject.id) };
}
