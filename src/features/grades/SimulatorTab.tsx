import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, CircleCheck, CircleX, FlaskConical, Info, Plus, RotateCcw, Target, X } from 'lucide-react';
import { Badge, Banner, Button, Card, Field, IconButton, Input, NumberInput, Segmented, Select, cx } from '@/components/ui';
import { fmtNum, pluralize, uid } from '@/lib/format';
import {
  requiredScore,
  summarizeCourse,
  summarizePeriod,
  type GradeContext,
  type RequiredResult,
  type SimScope,
  type Simulation,
} from '@/lib/grades';
import { newGrade } from '@/state/defaults';
import type { Course, GradeCategory, GradeItem, ID, Period } from '@/types';
import type { PeriodKey } from './GradesTab';
import { GradeNumber, fmtGrade, fmtRaw, gradeToneClass, isReplacingFinal, pct, shownGrade } from './shared';

type TargetMode = 'pass' | 'goal' | 'high' | 'custom';

interface PendingInput {
  item: GradeItem;
  period: Period;
  group: string;
  recovery: boolean;
}

interface EmptyCategory {
  key: string;
  period: Period;
  category: GradeCategory;
}

/**
 * Simulador: «¿qué necesito para…?» y «¿qué pasa si saco…?».
 * Trabaja con notas hipotéticas en memoria: nunca modifica las notas reales.
 */
export function SimulatorTab({ ctx, periodKey }: { ctx: GradeContext; periodKey: PeriodKey }) {
  const { course, subject } = ctx;
  const scaleMax = course.scaleMax;
  const high = Math.round(scaleMax * 0.8 * 100) / 100;

  const [targetMode, setTargetMode] = useState<TargetMode>(subject.targetGrade !== null ? 'goal' : 'pass');
  const [customTarget, setCustomTarget] = useState<number | null>(null);
  const [itemScores, setItemScores] = useState<Record<ID, number>>({});
  const [categoryScores, setCategoryScores] = useState<Record<string, number>>({});
  const [extraItems, setExtraItems] = useState<GradeItem[]>([]);
  const [fillValue, setFillValue] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);

  const scope: SimScope = useMemo(() => (periodKey === 'curso' ? { type: 'course' } : { type: 'period', periodId: periodKey }), [periodKey]);
  const scopePeriod = periodKey === 'curso' ? null : (course.periods.find((p) => p.id === periodKey) ?? null);
  const scopeName = scopePeriod ? scopePeriod.name : 'el curso';

  // Evaluaciones que entran en el ámbito elegido.
  const periods = useMemo(() => {
    if (scopePeriod) return [scopePeriod];
    return course.periods.filter((p) => {
      const cfg = subject.grading.periods[p.id];
      if (!cfg) return false;
      if (isReplacingFinal(p, subject)) return ctx.items.some((g) => g.periodId === p.id) || extraItems.some((g) => g.periodId === p.id);
      return cfg.weight > 0;
    });
  }, [scopePeriod, course.periods, subject, ctx.items, extraItems]);

  // Si una nota hipotética deja de tener sentido (la nota ya se ha puesto de verdad, se ha borrado…), se descarta.
  useEffect(() => {
    const pendingIds = new Set(ctx.items.filter((g) => g.score === null).map((g) => g.id));
    setItemScores((prev) => {
      const keys = Object.keys(prev);
      if (keys.every((k) => pendingIds.has(k))) return prev;
      return Object.fromEntries(keys.filter((k) => pendingIds.has(k)).map((k) => [k, prev[k]]));
    });
  }, [ctx.items]);

  const sim: Simulation = useMemo(() => ({ itemScores, categoryScores, extraItems }), [itemScores, categoryScores, extraItems]);
  const hasSim = Object.keys(itemScores).length + Object.keys(categoryScores).length + extraItems.length > 0;

  // Lo que aún no tiene nota (según las notas REALES, para que los campos no desaparezcan al rellenarlos).
  const { pending, emptyCategories } = useMemo(() => {
    const pendingList: PendingInput[] = [];
    const empty: EmptyCategory[] = [];
    for (const period of periods) {
      const detail = summarizePeriod(ctx, period.id).detail;
      for (const cat of detail.categories) {
        if (cat.category.weight <= 0) continue;
        for (const ev of cat.items) {
          if (ev.item.score === null) pendingList.push({ item: ev.item, period, group: cat.category.name, recovery: false });
        }
        if (cat.items.length === 0 && !extraItems.some((g) => g.periodId === period.id && g.categoryId === cat.category.id)) {
          empty.push({ key: `${period.id}:${cat.category.id}`, period, category: cat.category });
        }
      }
      const ids = new Set(ctx.items.filter((g) => g.periodId === period.id).map((g) => g.id));
      for (const g of ctx.items) {
        if (g.periodId !== period.id || g.score !== null || !g.recovery) continue;
        if (g.recovery.target === 'period') pendingList.push({ item: g, period, group: 'Recuperación de la evaluación', recovery: true });
        else if (g.recovery.itemId && ids.has(g.recovery.itemId)) {
          const target = ctx.items.find((x) => x.id === g.recovery?.itemId);
          pendingList.push({ item: g, period, group: `Recuperación de «${target?.name ?? 'nota'}»`, recovery: true });
        }
      }
    }
    return { pending: pendingList, emptyCategories: empty };
  }, [periods, ctx, extraItems]);

  const targets: { value: TargetMode; label: string; grade: number | null }[] = [
    { value: 'pass', label: `Aprobar (${fmtNum(course.passMark, 2, true)})`, grade: course.passMark },
    ...(subject.targetGrade !== null
      ? [{ value: 'goal' as TargetMode, label: `Mi objetivo (${fmtNum(subject.targetGrade, 2, true)})`, grade: subject.targetGrade }]
      : []),
    ...(Math.abs(high - course.passMark) > 1e-9 && (subject.targetGrade === null || Math.abs(high - subject.targetGrade) > 1e-9)
      ? [{ value: 'high' as TargetMode, label: `Un ${fmtNum(high, 2, true)}`, grade: high }]
      : []),
    { value: 'custom', label: 'Otra nota', grade: customTarget },
  ];
  const activeMode = targets.some((t) => t.value === targetMode) ? targetMode : 'pass';
  const target = targets.find((t) => t.value === activeMode)?.grade ?? null;

  const base = useMemo(() => (target === null ? null : requiredScore(ctx, scope, target)), [ctx, scope, target]);
  const result = useMemo(() => (target === null ? null : requiredScore(ctx, scope, target, sim)), [ctx, scope, target, sim]);

  const currentReal = useMemo(
    () => (scope.type === 'period' ? summarizePeriod(ctx, scope.periodId).provisional : summarizeCourse(ctx).provisional),
    [ctx, scope],
  );
  const currentSim = useMemo(
    () => (scope.type === 'period' ? summarizePeriod(ctx, scope.periodId, sim).provisional : summarizeCourse(ctx, sim).provisional),
    [ctx, scope, sim],
  );
  const courseReal = useMemo(() => summarizeCourse(ctx).provisional, [ctx]);
  const courseSim = useMemo(() => summarizeCourse(ctx, sim).provisional, [ctx, sim]);

  const reset = () => {
    setItemScores({});
    setCategoryScores({});
    setExtraItems([]);
    setFillValue(null);
  };

  const setItemScore = (id: ID, value: number | null) =>
    setItemScores((prev) => {
      const next = { ...prev };
      if (value === null) delete next[id];
      else next[id] = value;
      return next;
    });
  const setCategoryScore = (key: string, value: number | null) =>
    setCategoryScores((prev) => {
      const next = { ...prev };
      if (value === null) delete next[key];
      else next[key] = value;
      return next;
    });

  const fillAll = () => {
    if (fillValue === null) return;
    const v = Math.max(0, Math.min(scaleMax, fillValue));
    const items = { ...itemScores };
    for (const p of pending) {
      if (p.recovery) continue;
      const max = p.item.maxScore > 0 ? p.item.maxScore : scaleMax;
      items[p.item.id] = Math.round((v / scaleMax) * max * 100) / 100;
    }
    const cats = { ...categoryScores };
    for (const c of emptyCategories) cats[c.key] = v;
    setItemScores(items);
    setCategoryScores(cats);
  };

  const nothingToSimulate = pending.length === 0 && emptyCategories.length === 0 && extraItems.length === 0;

  return (
    <div className="space-y-4">
      <Banner tone="info">
        <span className="text-ink">El simulador no cambia tus notas reales.</span> Prueba notas hipotéticas y mira qué pasaría en {scopeName}.
      </Banner>

      {/* Objetivo */}
      <Card>
        <div className="flex items-center gap-2">
          <Target className="size-4 text-muted" aria-hidden />
          <h3 className="text-[15px] font-semibold text-ink">¿Qué nota quieres conseguir en {scopeName}?</h3>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Segmented
            ariaLabel="Objetivo"
            value={activeMode}
            onChange={setTargetMode}
            options={targets.map((t) => ({ value: t.value, label: t.label }))}
          />
          {activeMode === 'custom' && (
            <NumberInput
              autoFocus
              value={customTarget}
              onChange={setCustomTarget}
              min={0}
              max={scaleMax}
              placeholder={`0 – ${fmtNum(scaleMax, 2, true)}`}
              aria-label="Nota objetivo"
              className="w-28"
            />
          )}
        </div>

        {result && target !== null ? (
          <ResultPanel result={result} course={course} scopeName={scopeName} hasSim={hasSim} singlePending={pending.length === 1 && emptyCategories.length === 0 ? pending[0].item : null} />
        ) : (
          <p className="mt-3 text-sm text-muted">Escribe la nota que quieres alcanzar.</p>
        )}
      </Card>

      {/* Notas hipotéticas */}
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <FlaskConical className="size-4 text-muted" aria-hidden />
              <h3 className="text-[15px] font-semibold text-ink">¿Qué pasa si saco…?</h3>
            </div>
            <p className="mt-0.5 text-xs text-muted">Escribe notas hipotéticas en lo que aún no tiene nota. El resultado se recalcula al instante.</p>
          </div>
          <Button size="sm" variant="ghost" icon={<RotateCcw className="size-4" />} onClick={reset} disabled={!hasSim}>
            Restablecer
          </Button>
        </div>

        {nothingToSimulate && !adding && (
          <p className="mt-3 rounded-xl bg-surface-2 px-3 py-3 text-[13px] text-muted">
            No queda nada pendiente en {scopeName}. Puedes añadir una nota hipotética (por ejemplo, un examen que todavía no has apuntado).
          </p>
        )}

        {(pending.length > 0 || emptyCategories.length > 0) && (
          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl bg-surface-2 px-3 py-2">
            <span className="text-[13px] text-muted">Poner un</span>
            <NumberInput
              value={fillValue}
              onChange={setFillValue}
              min={0}
              max={scaleMax}
              placeholder={fmtNum(Math.round(scaleMax * 0.9 * 100) / 100, 2, true)}
              aria-label="Nota para todo lo pendiente"
              className="w-20"
            />
            <span className="text-[13px] text-muted">en todo lo pendiente</span>
            <Button size="sm" variant="soft" onClick={fillAll} disabled={fillValue === null}>
              Aplicar
            </Button>
          </div>
        )}

        <div className="mt-2 divide-y divide-line">
          {pending.map((p) => (
            <div key={p.item.id} className="flex items-center gap-3 py-2.5" data-testid="sim-item">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-ink">{p.item.name || 'Sin nombre'}</p>
                <p className="truncate text-xs text-muted">
                  {scope.type === 'course' ? `${p.period.name} · ` : ''}
                  {p.group}
                </p>
              </div>
              <NumberInput
                value={itemScores[p.item.id] ?? null}
                onChange={(v) => setItemScore(p.item.id, v)}
                min={0}
                max={p.item.maxScore}
                placeholder="—"
                suffix={`/${fmtRaw(p.item.maxScore)}`}
                aria-label={`Nota hipotética de ${p.item.name}`}
                className="w-24 shrink-0"
              />
            </div>
          ))}
          {emptyCategories.map((c) => (
            <div key={c.key} className="flex items-center gap-3 py-2.5" data-testid="sim-category">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-ink">{c.category.name || 'Categoría'}</p>
                <p className="truncate text-xs text-muted">
                  {scope.type === 'course' ? `${c.period.name} · ` : ''}
                  Sin notas todavía · media de la categoría ({pct(c.category.weight)})
                </p>
              </div>
              <NumberInput
                value={categoryScores[c.key] ?? null}
                onChange={(v) => setCategoryScore(c.key, v)}
                min={0}
                max={scaleMax}
                placeholder="—"
                suffix={`/${fmtRaw(scaleMax)}`}
                aria-label={`Media hipotética de ${c.category.name}`}
                className="w-24 shrink-0"
              />
            </div>
          ))}
          {extraItems.map((g) => {
            const period = course.periods.find((p) => p.id === g.periodId);
            const cat = subject.grading.periods[g.periodId]?.categories.find((c) => c.id === g.categoryId);
            return (
              <div key={g.id} className="flex items-center gap-3 py-2.5" data-testid="sim-extra">
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-1.5 truncate text-sm font-medium text-ink">
                    <span className="truncate">{g.name}</span>
                    <Badge tone="accent">Hipotética</Badge>
                  </p>
                  <p className="truncate text-xs text-muted">
                    {scope.type === 'course' && period ? `${period.name} · ` : ''}
                    {cat?.name ?? 'Categoría'}
                    {cat?.itemWeighting === 'custom' && g.weight !== null ? ` · peso ${pct(g.weight)} en la categoría` : ''}
                  </p>
                </div>
                <span className="tabular shrink-0 text-sm font-semibold text-ink">
                  {fmtRaw(g.score)}
                  <span className="text-xs font-normal text-faint">/{fmtRaw(g.maxScore)}</span>
                </span>
                <IconButton label={`Quitar ${g.name}`} size="sm" onClick={() => setExtraItems((prev) => prev.filter((x) => x.id !== g.id))}>
                  <X className="size-4" />
                </IconButton>
              </div>
            );
          })}
        </div>

        {adding ? (
          <ExtraForm
            ctx={ctx}
            periods={scopePeriod ? [scopePeriod] : course.periods.filter((p) => (subject.grading.periods[p.id]?.categories.length ?? 0) > 0)}
            onCancel={() => setAdding(false)}
            onAdd={(g) => {
              setExtraItems((prev) => [...prev, g]);
              setAdding(false);
            }}
          />
        ) : (
          <div className="-ml-1.5 mt-2">
            <Button size="sm" variant="ghost" icon={<Plus className="size-4" />} onClick={() => setAdding(true)}>
              Añadir nota hipotética
            </Button>
          </div>
        )}

        {/* Comparación con la situación actual */}
        {hasSim && (
          <div className="mt-3 rounded-xl border border-accent/25 bg-accent/8 p-3" data-testid="sim-compare">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-faint">Con tus notas hipotéticas</p>
            <Compare label={scopePeriod ? scopePeriod.name : 'Nota final del curso'} from={currentReal} to={currentSim} course={course} />
            {scopePeriod && courseSim !== null && (
              <Compare label="Nota final del curso" from={courseReal} to={courseSim} course={course} small />
            )}
            {base && result && base.status !== result.status && result.status !== 'no_pending' && (
              <p className="mt-1.5 text-xs text-muted">
                {result.status === 'secured'
                  ? 'Con estas notas ya tendrías el objetivo asegurado.'
                  : result.status === 'impossible'
                    ? 'Con estas notas el objetivo dejaría de ser alcanzable.'
                    : 'Con estas notas el objetivo sigue siendo alcanzable.'}
              </p>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}

/* ───────────────────────────── Resultado ───────────────────────────── */

function ResultPanel({
  result,
  course,
  scopeName,
  hasSim,
  singlePending,
}: {
  result: RequiredResult;
  course: Course;
  scopeName: string;
  hasSim: boolean;
  singlePending: GradeItem | null;
}) {
  const scaleMax = course.scaleMax;
  const t = fmtNum(result.target, 2, true);
  const rest = result.unknowns === 1 ? 'la nota que queda' : `las ${result.unknowns} notas que quedan`;
  let tone: 'ok' | 'danger' | 'accent' | 'muted';
  let icon = <Info className="size-5" aria-hidden />;
  let title: string;
  let body: string;
  let big: string | null = null;

  if (result.status === 'reachable') {
    tone = 'accent';
    icon = <Target className="size-5" aria-hidden />;
    big = fmtNum(result.needed, 2);
    title = result.unknowns === 1 ? `Necesitas un ${big} en la nota que queda` : `Necesitas un ${big} de media en lo que queda`;
    body = `Sacando al menos un ${big} sobre ${fmtNum(scaleMax, 2, true)} en ${rest}, llegas al ${t} en ${scopeName}. Es alcanzable.`;
    if (singlePending && singlePending.maxScore > 0 && Math.abs(singlePending.maxScore - scaleMax) > 1e-9 && result.needed !== null) {
      body += ` En «${singlePending.name}» equivale a un ${fmtNum((result.needed / scaleMax) * singlePending.maxScore, 2, true)} sobre ${fmtRaw(singlePending.maxScore)}.`;
    }
  } else if (result.status === 'secured') {
    tone = 'ok';
    icon = <CircleCheck className="size-5" aria-hidden />;
    title = 'Ya lo tienes asegurado';
    body = `Aunque sacaras un 0 en ${rest}, tendrías un ${fmtGrade(result.min, course)} en ${scopeName}, que ya llega al ${t}.`;
  } else if (result.status === 'impossible') {
    tone = 'danger';
    icon = <CircleX className="size-5" aria-hidden />;
    title = 'Matemáticamente imposible';
    body =
      result.max === null
        ? `Todavía no hay nada con lo que calcular la nota de ${scopeName}.`
        : `Aunque sacaras un ${fmtNum(scaleMax, 2, true)} en ${rest}, como máximo llegarías a un ${fmtGrade(result.max, course)} en ${scopeName}. No alcanza el ${t}.`;
  } else {
    const reached = result.current !== null && result.current >= result.target - 1e-9;
    tone = result.current === null ? 'muted' : reached ? 'ok' : 'danger';
    icon = result.current === null ? <Info className="size-5" aria-hidden /> : reached ? <CircleCheck className="size-5" aria-hidden /> : <CircleX className="size-5" aria-hidden />;
    title = hasSim ? 'Con estas notas no quedaría nada pendiente' : 'No quedan notas pendientes';
    body =
      result.current === null
        ? `Aún no hay notas en ${scopeName}. Añade notas (reales o hipotéticas) para simular.`
        : `${hasSim ? 'Te quedaría' : 'Tu nota es'} un ${fmtGrade(result.current, course)} en ${scopeName}: ${reached ? `alcanzas el ${t}` : `no alcanzas el ${t}`}.`;
  }

  const toneCls = {
    ok: 'border-ok/30 bg-ok/10',
    danger: 'border-danger/30 bg-danger/10',
    accent: 'border-accent/25 bg-accent/8',
    muted: 'border-line bg-surface-2',
  }[tone];
  const iconCls = { ok: 'text-ok', danger: 'text-danger', accent: 'text-accent', muted: 'text-muted' }[tone];

  return (
    <div className={cx('mt-3 rounded-xl border p-3.5', toneCls)} role="status" data-testid="sim-result" data-status={result.status}>
      <div className="flex items-start gap-3">
        <span className={cx('mt-0.5 shrink-0', iconCls)}>{icon}</span>
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-semibold text-ink">{title}</p>
          <p className="mt-0.5 text-[13px] text-muted">{body}</p>
        </div>
        {big && <p className={cx('tabular shrink-0 text-3xl font-bold leading-none', iconCls)}>{big}</p>}
      </div>
      {result.min !== null && result.max !== null && (
        <RangeBar min={result.min} max={result.max} current={result.current} target={result.target} course={course} />
      )}
    </div>
  );
}

/** Barra con el intervalo de notas alcanzable, la nota actual y el objetivo. */
function RangeBar({ min, max, current, target, course }: { min: number; max: number; current: number | null; target: number; course: Course }) {
  const scaleMax = course.scaleMax;
  const pos = (n: number) => `${Math.max(0, Math.min(100, (n / scaleMax) * 100))}%`;
  const lo = Math.min(min, max);
  const hi = Math.max(min, max);
  return (
    <div className="mt-3">
      <div className="relative h-2 rounded-full bg-surface-3" aria-hidden>
        <div className="absolute inset-y-0 rounded-full bg-accent/45" style={{ left: pos(lo), width: `calc(${pos(hi)} - ${pos(lo)})`, minWidth: 4 }} />
        {current !== null && (
          <span className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface bg-ink" style={{ left: pos(current) }} />
        )}
        <span className="absolute -top-1 h-4 w-0.5 -translate-x-1/2 rounded bg-danger" style={{ left: pos(target) }} />
      </div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
        <span>
          Mínima alcanzable <b className={cx('tabular', gradeToneClass(lo, course))}>{fmtGrade(lo, course)}</b>
        </span>
        <span>
          Máxima alcanzable <b className={cx('tabular', gradeToneClass(hi, course))}>{fmtGrade(hi, course)}</b>
        </span>
        {current !== null && (
          <span className="inline-flex items-center gap-1">
            <span className="size-2 rounded-full bg-ink" aria-hidden /> Ahora <b className="tabular text-ink">{fmtGrade(current, course)}</b>
          </span>
        )}
        <span className="inline-flex items-center gap-1">
          <span className="h-3 w-0.5 rounded bg-danger" aria-hidden /> Objetivo <b className="tabular text-ink">{fmtNum(target, 2, true)}</b>
        </span>
      </div>
    </div>
  );
}

function Compare({ label, from, to, course, small }: { label: string; from: number | null; to: number | null; course: Course; small?: boolean }) {
  const a = shownGrade(from, course);
  const b = shownGrade(to, course);
  const delta = a !== null && b !== null ? b - a : null;
  return (
    <div className={cx('flex flex-wrap items-center gap-x-2 gap-y-0.5', small ? 'mt-1 text-[13px]' : 'mt-1.5 text-base')}>
      <span className="min-w-0 truncate text-[13px] text-muted">{label}:</span>
      <GradeNumber value={from} course={course} title="Situación actual" />
      <ArrowRight className="size-3.5 text-faint" aria-hidden />
      <GradeNumber value={to} course={course} title="Con las notas hipotéticas" className={small ? '' : 'text-xl'} />
      {delta !== null && Math.abs(delta) > 1e-9 && (
        <Badge tone={delta > 0 ? 'ok' : 'danger'}>
          {delta > 0 ? '+' : '−'}
          {fmtNum(Math.abs(delta), course.rounding.decimals)}
        </Badge>
      )}
      {delta !== null && Math.abs(delta) <= 1e-9 && <Badge>Sin cambios</Badge>}
    </div>
  );
}

/* ───────────────────────────── Nota hipotética nueva ───────────────────────────── */

function ExtraForm({
  ctx,
  periods,
  onAdd,
  onCancel,
}: {
  ctx: GradeContext;
  periods: Period[];
  onAdd: (item: GradeItem) => void;
  onCancel: () => void;
}) {
  const { course, subject } = ctx;
  const [periodId, setPeriodId] = useState<ID>(periods[0]?.id ?? '');
  const categories = subject.grading.periods[periodId]?.categories ?? [];
  const [categoryId, setCategoryId] = useState<ID>(categories[0]?.id ?? '');
  const [name, setName] = useState('');
  const [score, setScore] = useState<number | null>(null);
  const [maxScore, setMaxScore] = useState<number | null>(course.scaleMax);
  const [weight, setWeight] = useState<number | null>(null);

  const category = categories.find((c) => c.id === categoryId) ?? categories[0];
  const custom = category?.itemWeighting === 'custom';
  const max = maxScore !== null && maxScore > 0 ? maxScore : null;
  const valid = !!category && score !== null && max !== null && score >= 0 && score <= max && (!custom || (weight !== null && weight > 0));

  if (periods.length === 0) {
    return (
      <p className="mt-3 rounded-xl bg-surface-2 px-3 py-3 text-[13px] text-muted">
        Antes hay que definir las categorías de evaluación en la pestaña Criterios.
        <Button size="sm" variant="ghost" className="ml-2" onClick={onCancel}>
          Cerrar
        </Button>
      </p>
    );
  }

  const add = () => {
    if (!valid || !category || score === null || max === null) return;
    onAdd(
      newGrade({
        id: `sim-${uid()}`,
        subjectId: subject.id,
        periodId,
        categoryId: category.id,
        name: name.trim() || `Nota hipotética (${category.name})`,
        score,
        maxScore: max,
        weight: custom ? weight : null,
      }),
    );
  };

  return (
    <div className="mt-3 rounded-xl border border-line p-3" data-testid="sim-extra-form">
      <p className="text-[13px] font-medium text-ink">Nueva nota hipotética</p>
      <div className="mt-2 grid gap-3 sm:grid-cols-2">
        <Field label="Nombre (opcional)">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Examen del tema 6" />
        </Field>
        {periods.length > 1 && (
          <Field label="Evaluación">
            <Select
              value={periodId}
              onChange={(e) => {
                setPeriodId(e.target.value);
                setCategoryId(subject.grading.periods[e.target.value]?.categories[0]?.id ?? '');
              }}
            >
              {periods.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field label="Categoría">
          <Select value={category?.id ?? ''} onChange={(e) => setCategoryId(e.target.value)}>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name || 'Sin nombre'} ({pct(c.weight)})
              </option>
            ))}
          </Select>
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Nota">
            <NumberInput value={score} onChange={setScore} min={0} max={max ?? undefined} aria-label="Nota hipotética" />
          </Field>
          <Field label="Sobre">
            <NumberInput value={maxScore} onChange={setMaxScore} min={0.01} aria-label="Nota máxima" />
          </Field>
        </div>
        {custom && (
          <Field label="Peso dentro de la categoría" hint="Esta categoría usa peso propio por nota.">
            <NumberInput value={weight} onChange={setWeight} min={0} max={100} suffix="%" aria-label="Peso dentro de la categoría" />
          </Field>
        )}
      </div>
      <div className="mt-3 flex justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={onCancel}>
          Cancelar
        </Button>
        <Button size="sm" variant="primary" onClick={add} disabled={!valid}>
          Añadir
        </Button>
      </div>
      {!valid && score !== null && max !== null && score > max && (
        <p className="mt-1 text-right text-xs text-danger">La nota no puede ser mayor que {fmtRaw(max)}.</p>
      )}
      {categories.length === 0 && <p className="mt-1 text-xs text-warn">{pluralize(0, 'categoría', 'categorías')}: define los criterios de esta evaluación primero.</p>}
    </div>
  );
}
