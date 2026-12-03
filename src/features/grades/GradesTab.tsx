import { useMemo, useState, type KeyboardEvent } from 'react';
import {
  CalendarDays,
  Check,
  CornerDownRight,
  Ellipsis,
  FlaskConical,
  Pencil,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import {
  Badge,
  Banner,
  Button,
  Card,
  EmptyState,
  IconButton,
  Menu,
  NumberInput,
  ProgressBar,
  cx,
  type MenuItem,
} from '@/components/ui';
import { fmtDate } from '@/lib/dates';
import { fmtNum, pluralize } from '@/lib/format';
import {
  failCapOf,
  gradingWarnings,
  summarizeCourse,
  summarizePeriod,
  type CategoryEval,
  type GradeContext,
  type ItemEval,
} from '@/lib/grades';
import { deleteGrade, saveGrade } from '@/state/actions';
import { openEditor, toast } from '@/state/ui';
import type { Course, GradeItem, ID, Period } from '@/types';
import { GradeNumber, StateBadge, Stat, fmtGrade, fmtRaw, gradeToneClass, isReplacingFinal, pct, shownGrade } from './shared';

export type PeriodKey = ID | 'curso';

interface Props {
  ctx: GradeContext;
  periodKey: PeriodKey;
  onPeriodChange: (key: PeriodKey) => void;
  onOpenCriteria: (periodId?: ID) => void;
  onOpenSimulator: () => void;
}

export function GradesTab({ ctx, periodKey, onPeriodChange, onOpenCriteria, onOpenSimulator }: Props) {
  const period = periodKey === 'curso' ? null : (ctx.course.periods.find((p) => p.id === periodKey) ?? null);
  return period ? (
    <PeriodView ctx={ctx} period={period} onOpenCriteria={onOpenCriteria} onOpenSimulator={onOpenSimulator} onPeriodChange={onPeriodChange} />
  ) : (
    <CourseView ctx={ctx} onPeriodChange={onPeriodChange} onOpenCriteria={onOpenCriteria} onOpenSimulator={onOpenSimulator} />
  );
}

/* ───────────────────────────── Acciones ───────────────────────────── */

function removeGrade(item: GradeItem, all: GradeItem[]): void {
  const linked = all.filter((g) => g.recovery?.target === 'item' && g.recovery.itemId === item.id);
  deleteGrade(item.id);
  toast(linked.length > 0 ? 'Nota y su recuperación eliminadas' : 'Nota eliminada', {
    action: {
      label: 'Deshacer',
      onClick: () => {
        saveGrade(item);
        for (const g of linked) saveGrade(g);
      },
    },
  });
}

function addRecoveryFor(item: GradeItem): void {
  openEditor({
    kind: 'grade',
    defaults: {
      subjectId: item.subjectId,
      periodId: item.periodId,
      categoryId: item.categoryId,
      name: `Recuperación · ${item.name}`,
      maxScore: item.maxScore,
      recovery: { target: 'item', itemId: item.id },
    },
  });
}

/* ───────────────────────────── Evaluación ───────────────────────────── */

function PeriodView({
  ctx,
  period,
  onOpenCriteria,
  onOpenSimulator,
  onPeriodChange,
}: {
  ctx: GradeContext;
  period: Period;
  onOpenCriteria: (periodId?: ID) => void;
  onOpenSimulator: () => void;
  onPeriodChange: (key: PeriodKey) => void;
}) {
  const { course, subject } = ctx;
  const summary = useMemo(() => summarizePeriod(ctx, period.id), [ctx, period.id]);
  const courseSummary = useMemo(() => summarizeCourse(ctx), [ctx]);
  const warnings = useMemo(() => gradingWarnings(ctx).filter((w) => w.periodId === period.id || w.periodId === null), [ctx, period.id]);
  const detail = summary.detail;
  const periodItems = useMemo(() => ctx.items.filter((g) => g.periodId === period.id), [ctx.items, period.id]);

  const categoryIds = new Set(summary.config.categories.map((c) => c.id));
  const itemIds = new Set(periodItems.map((g) => g.id));
  // Notas que el cálculo no puede usar: sin categoría válida o recuperaciones de una nota que ya no existe.
  const orphans = periodItems.filter((g) =>
    g.recovery
      ? g.recovery.target === 'item' && (!g.recovery.itemId || !itemIds.has(g.recovery.itemId))
      : !g.categoryId || !categoryIds.has(g.categoryId),
  );
  const recoveriesOf = (id: ID) => periodItems.filter((g) => g.recovery?.target === 'item' && g.recovery.itemId === id);

  const replacing = isReplacingFinal(period, subject);
  const weightNote = replacing
    ? subject.grading.finalPeriodRule === 'replace'
      ? 'Si tiene nota, sustituye a la media de las evaluaciones como nota final del curso.'
      : 'Si tiene nota y es mayor que la media de las evaluaciones, la sustituye como nota final del curso.'
    : subject.grading.finalMode === 'continuous_last'
      ? 'Evaluación continua: la nota final del curso es la de la última evaluación calificada.'
      : summary.config.weight > 0
        ? `Vale el ${pct(summary.config.weight)} de la nota final del curso.`
        : 'Tiene peso 0 %: no cuenta para la nota final del curso.';

  const addGrade = (categoryId: ID | null) =>
    openEditor({ kind: 'grade', defaults: { subjectId: subject.id, periodId: period.id, categoryId } });

  return (
    <div className="space-y-4">
      {/* Cabecera de la evaluación */}
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-faint">
              {summary.provisional === null ? period.name : summary.complete ? 'Nota definitiva' : 'Nota provisional'}
            </p>
            <p className={cx('tabular mt-0.5 text-[40px] font-bold leading-none', gradeToneClass(summary.provisional, course))} data-testid="period-grade">
              {fmtGrade(summary.provisional, course)}
            </p>
          </div>
          <div className="flex flex-col items-end gap-1.5">
            <StateBadge grade={summary.provisional} complete={summary.complete} />
            <Button size="sm" variant="ghost" icon={<FlaskConical className="size-4" />} onClick={onOpenSimulator}>
              Simular
            </Button>
          </div>
        </div>

        <p className="mt-2 text-[13px] text-muted">
          {summary.provisional === null ? (
            detail.hasItems ? (
              'Todavía no hay ninguna nota calificada. Las pendientes no cuentan como cero.'
            ) : (
              'Aún no hay notas en esta evaluación.'
            )
          ) : summary.complete ? (
            'Todo está calificado.'
          ) : (
            <>
              {summary.pendingCount === 1 ? 'Falta 1 nota' : `Faltan ${summary.pendingCount} notas`} por poner.{' '}
              <span className="text-ink">Lo pendiente no cuenta como cero:</span> la media solo usa lo ya calificado.
            </>
          )}
        </p>

        {summary.provisional !== null && !summary.complete && (
          <div className="mt-3 grid grid-cols-3 gap-2">
            <Stat label="Mínima" hint="Nota si sacaras un 0 en todo lo que queda">
              <GradeNumber value={summary.min} course={course} />
            </Stat>
            <Stat label="Máxima" hint={`Nota si sacaras un ${fmtNum(course.scaleMax, 2, true)} en todo lo que queda`}>
              <GradeNumber value={summary.max} course={course} />
            </Stat>
            <Stat label="Calificado" hint="Parte de la evaluación que ya tiene nota">
              <span className="tabular">{pct(summary.gradedPct)}</span>
              <ProgressBar value={summary.gradedPct / 100} height={4} className="mt-1" label="Porcentaje calificado" />
            </Stat>
          </div>
        )}

        <p className="mt-3 text-xs text-faint">
          {weightNote}{' '}
          {courseSummary.provisional !== null && (
            <button type="button" className="font-medium text-accent hover:underline" onClick={() => onPeriodChange('curso')}>
              Nota final del curso: {fmtGrade(courseSummary.provisional, course)} ({courseSummary.complete ? 'definitiva' : 'provisional'})
            </button>
          )}
        </p>
      </Card>

      {detail.minFailed.length > 0 && (
        <Banner tone="danger" title="No alcanzas una nota mínima obligatoria">
          {detail.minFailed.length === 1 ? 'En «' + detail.minFailed[0] + '»' : 'En ' + detail.minFailed.map((n) => `«${n}»`).join(', ')} no llegas al
          mínimo exigido, así que la nota de la evaluación se limita a {fmtGrade(failCapOf(ctx), course)}
          {detail.rawGrade !== null && ` (sin ese límite sería ${fmtGrade(detail.rawGrade, course)})`}.
        </Banner>
      )}
      {detail.recoveryApplied && (
        <Banner tone="info" title="Recuperación de la evaluación aplicada">
          La nota de la evaluación tiene en cuenta la recuperación
          {detail.rawGrade !== null && ` (antes de recuperar: ${fmtGrade(detail.minFailed.length > 0 ? Math.min(detail.rawGrade, failCapOf(ctx)) : detail.rawGrade, course)})`}.
        </Banner>
      )}
      {warnings.map((w, i) => (
        <Banner
          key={i}
          tone="warn"
          action={
            <Button size="sm" onClick={() => onOpenCriteria(w.periodId ?? undefined)}>
              Revisar
            </Button>
          }
        >
          <span className="text-ink">{w.message}</span>
        </Banner>
      ))}

      {/* Categorías */}
      {summary.config.categories.length === 0 ? (
        <Card>
          <EmptyState
            icon={<SlidersHorizontal />}
            title="Esta evaluación no tiene categorías"
            description="Define cómo se evalúa (exámenes, trabajos, actividades…) y el peso de cada parte."
            action={
              <Button variant="primary" onClick={() => onOpenCriteria(period.id)}>
                Definir criterios
              </Button>
            }
          />
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {detail.categories.map((cat) => (
            <CategoryCard
              key={cat.category.id}
              cat={cat}
              ctx={ctx}
              recoveriesOf={recoveriesOf}
              onAdd={() => addGrade(cat.category.id)}
            />
          ))}
        </div>
      )}

      {/* Recuperación de la evaluación completa */}
      {detail.recoveries.length > 0 && (
        <Card>
          <div className="mb-1 flex items-center gap-2">
            <RotateCcw className="size-4 text-muted" aria-hidden />
            <h3 className="text-sm font-semibold text-ink">Recuperación de la evaluación</h3>
          </div>
          <p className="mb-1 text-xs text-muted">{recoveryRule(ctx)}</p>
          <div className="divide-y divide-line">
            {detail.recoveries.map((r) => (
              <SimpleRow key={r.item.id} item={r.item} ctx={ctx} label="Recuperación" />
            ))}
          </div>
        </Card>
      )}

      {orphans.length > 0 && (
        <Card className="border-warn/40">
          <h3 className="text-sm font-semibold text-ink">Notas que no se están contando</h3>
          <p className="mb-1 mt-0.5 text-xs text-muted">No tienen una categoría válida. Edítalas y elige una categoría para que entren en la media.</p>
          <div className="divide-y divide-line">
            {orphans.map((g) => (
              <SimpleRow key={g.id} item={g} ctx={ctx} label="Sin categoría" />
            ))}
          </div>
        </Card>
      )}

      {summary.config.categories.length > 0 && (
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="ghost"
            icon={<RotateCcw className="size-4" />}
            onClick={() =>
              openEditor({
                kind: 'grade',
                defaults: {
                  subjectId: subject.id,
                  periodId: period.id,
                  categoryId: null,
                  name: `Recuperación · ${period.name}`,
                  recovery: { target: 'period', itemId: null },
                },
              })
            }
          >
            Añadir recuperación de la evaluación
          </Button>
          <Button size="sm" variant="ghost" icon={<SlidersHorizontal className="size-4" />} onClick={() => onOpenCriteria(period.id)}>
            Criterios de evaluación
          </Button>
        </div>
      )}
    </div>
  );
}

function recoveryRule(ctx: GradeContext): string {
  const { mode, cap } = ctx.subject.grading.recovery;
  const base =
    mode === 'replace'
      ? 'La recuperación sustituye a la nota original.'
      : mode === 'average'
        ? 'Se hace la media entre la nota original y la recuperación.'
        : 'Cuenta la mejor de las dos notas (original o recuperación).';
  return cap !== null ? `${base} La recuperación vale como máximo un ${fmtGrade(cap, ctx.course)}.` : base;
}

/* ───────────────────────────── Categoría ───────────────────────────── */

function CategoryCard({
  cat,
  ctx,
  recoveriesOf,
  onAdd,
}: {
  cat: CategoryEval;
  ctx: GradeContext;
  recoveriesOf: (id: ID) => GradeItem[];
  onAdd: () => void;
}) {
  const { course } = ctx;
  const c = cat.category;
  const normalized = c.weight > 0 && Math.abs(cat.share - c.weight) > 0.05;
  const custom = c.itemWeighting === 'custom';

  return (
    <Card className="flex flex-col" data-testid="category-card">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <h3 className="truncate text-[15px] font-semibold text-ink">{c.name || 'Sin nombre'}</h3>
            <Badge tone="accent" title="Peso de la categoría en la evaluación">
              {pct(c.weight)}
            </Badge>
            {c.minGrade !== null && (
              <Badge tone={cat.minFailed ? 'danger' : 'neutral'} title={c.minScope === 'each' ? 'Nota mínima exigida en cada nota' : 'Nota mínima exigida a la media de la categoría'}>
                Mínimo {fmtNum(c.minGrade, 2, true)}
                {c.minScope === 'each' ? ' en cada nota' : ''}
              </Badge>
            )}
          </div>
          <p className="mt-1 text-xs text-muted">
            {c.weight <= 0
              ? 'Peso 0 %: no cuenta en la evaluación.'
              : cat.counted
                ? `Aporta ${fmtNum(cat.contribution, 2)} puntos a la evaluación`
                : cat.items.length === 0
                  ? 'Sin notas: no cuenta todavía'
                  : 'Solo tiene notas pendientes: no cuenta todavía'}
            {normalized && ` · equivale al ${pct(cat.share)} porque los pesos no suman 100 %`}
            {custom && ' · peso propio por nota'}
          </p>
        </div>
        <div className="shrink-0 text-right leading-tight">
          <p className={cx('tabular text-xl font-bold', gradeToneClass(cat.average, course))} data-testid="category-average">
            {cat.average === null ? '—' : fmtNum(cat.average, 2)}
          </p>
          <p className="text-[10px] font-medium uppercase tracking-wide text-faint">Media</p>
        </div>
      </div>

      <div className="mt-2 flex-1 divide-y divide-line">
        {cat.items.map((ev) => (
          <ItemRow key={ev.item.id} ev={ev} cat={cat} ctx={ctx} recoveries={recoveriesOf(ev.item.id)} />
        ))}
        {cat.items.length === 0 && <p className="py-3 text-[13px] text-faint">Todavía no hay notas en esta categoría.</p>}
      </div>

      <div className="-mb-1 -ml-1.5 mt-2">
        <Button size="sm" variant="ghost" icon={<Plus className="size-4" />} onClick={onAdd}>
          Añadir nota
        </Button>
      </div>
    </Card>
  );
}

/* ───────────────────────────── Nota ───────────────────────────── */

function QuickScore({ item, onDone }: { item: GradeItem; onDone: () => void }) {
  const [value, setValue] = useState<number | null>(null);
  const valid = value !== null && value >= 0 && value <= item.maxScore;
  const save = () => {
    if (!valid) return;
    saveGrade({ ...item, score: value });
    toast('Nota guardada', { type: 'success' });
    onDone();
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') save();
    if (e.key === 'Escape') onDone();
  };
  return (
    <div className="flex shrink-0 items-center gap-1">
      <NumberInput
        autoFocus
        value={value}
        onChange={setValue}
        min={0}
        max={item.maxScore}
        onKeyDown={onKey}
        aria-label={`Nota de ${item.name}`}
        placeholder="Nota"
        suffix={`/${fmtRaw(item.maxScore)}`}
        className="w-24"
      />
      <IconButton label="Guardar nota" size="sm" variant="soft" disabled={!valid} onClick={save}>
        <Check className="size-4" />
      </IconButton>
      <IconButton label="Cancelar" size="sm" onClick={onDone}>
        <X className="size-4" />
      </IconButton>
    </div>
  );
}

function ScoreBlock({ item, scaled, course, original }: { item: GradeItem; scaled: number | null; course: Course; original?: number | null }) {
  if (item.score === null) return null;
  const otherScale = Math.abs(item.maxScore - course.scaleMax) > 1e-9;
  const changed = original !== undefined && original !== null && scaled !== null && Math.abs(original - scaled) > 1e-9;
  return (
    <div className="shrink-0 text-right leading-tight">
      <p className="tabular">
        <span className={cx('text-base font-semibold', changed ? 'text-faint line-through' : gradeToneClass(scaled, course))}>{fmtRaw(item.score)}</span>
        <span className="text-xs text-faint">/{fmtRaw(item.maxScore)}</span>
      </p>
      {changed ? (
        <p className={cx('tabular text-xs font-semibold', gradeToneClass(scaled, course))} title="Nota que cuenta tras la recuperación">
          cuenta {fmtNum(scaled, 2, true)}
        </p>
      ) : (
        otherScale && scaled !== null && (
          <p className="tabular text-[11px] text-faint" title={`Equivalente sobre ${fmtRaw(course.scaleMax)}`}>
            = {fmtNum(scaled, 2)}
          </p>
        )
      )}
    </div>
  );
}

function ItemRow({ ev, cat, ctx, recoveries }: { ev: ItemEval; cat: CategoryEval; ctx: GradeContext; recoveries: GradeItem[] }) {
  const { course } = ctx;
  const { item } = ev;
  const [quick, setQuick] = useState(false);
  const custom = cat.category.itemWeighting === 'custom';

  const items: MenuItem[] = [
    { label: 'Editar', icon: <Pencil />, onClick: () => openEditor({ kind: 'grade', id: item.id }) },
    ...(item.score === null ? [{ label: 'Poner nota', icon: <Check />, onClick: () => setQuick(true) }] : []),
    ...(item.score !== null
      ? [{ label: 'Marcar como pendiente', icon: <RotateCcw />, onClick: () => saveGrade({ ...item, score: null }) }]
      : []),
    { label: 'Añadir recuperación', icon: <CornerDownRight />, onClick: () => addRecoveryFor(item) },
    { label: 'Eliminar', icon: <Trash2 />, danger: true, separator: true, onClick: () => removeGrade(item, ctx.items) },
  ];

  const meta: string[] = [];
  if (item.date) meta.push(fmtDate(item.date, 'd MMM yyyy'));
  if (cat.category.weight > 0) {
    meta.push(
      custom
        ? `peso ${pct(Math.max(0, item.weight ?? 0))} en la categoría → ${pct(ev.effectivePct)} de la evaluación`
        : `${pct(ev.effectivePct)} de la evaluación`,
    );
  }

  return (
    <div data-testid="grade-row">
      <div className="flex items-center gap-2 py-2.5">
        <button type="button" className="min-w-0 flex-1 text-left" onClick={() => openEditor({ kind: 'grade', id: item.id })}>
          <span className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
            <span className="min-w-0 truncate text-sm font-medium text-ink">{item.name || 'Sin nombre'}</span>
            {ev.pending && (
              <Badge tone="warn" title="Las notas pendientes no cuentan como cero">
                Pendiente · no cuenta todavía
              </Badge>
            )}
            {ev.recovered && <Badge tone="accent">Recuperada</Badge>}
            {item.examId && (
              <Badge title="Vinculada a un examen del calendario">
                <CalendarDays className="size-3" aria-hidden />
                Examen
              </Badge>
            )}
          </span>
          {meta.length > 0 && <span className="mt-0.5 block text-xs text-muted">{meta.join(' · ')}</span>}
          {item.notes && <span className="mt-0.5 block truncate text-xs text-faint">{item.notes}</span>}
        </button>
        {quick ? (
          <QuickScore item={item} onDone={() => setQuick(false)} />
        ) : (
          <>
            {item.score === null ? (
              <Button size="sm" variant="soft" onClick={() => setQuick(true)}>
                Poner nota
              </Button>
            ) : (
              <ScoreBlock item={item} scaled={ev.scaled} original={ev.original} course={course} />
            )}
            <Menu items={items}>
              {(props) => (
                <IconButton label={`Opciones de ${item.name || 'la nota'}`} size="sm" {...props}>
                  <Ellipsis className="size-4" />
                </IconButton>
              )}
            </Menu>
          </>
        )}
      </div>
      {recoveries.map((rec) => (
        <div key={rec.id} className="flex items-start gap-1.5 pb-1 pl-2">
          <CornerDownRight className="mt-3 size-3.5 shrink-0 text-faint" aria-hidden />
          <div className="min-w-0 flex-1">
            <SimpleRow item={rec} ctx={ctx} label="Recuperación" compact />
          </div>
        </div>
      ))}
    </div>
  );
}

/** Fila sencilla para recuperaciones y notas sin categoría. */
function SimpleRow({ item, ctx, label, compact }: { item: GradeItem; ctx: GradeContext; label: string; compact?: boolean }) {
  const { course } = ctx;
  const [quick, setQuick] = useState(false);
  const scaled = item.score === null ? null : (item.score / (item.maxScore > 0 ? item.maxScore : course.scaleMax)) * course.scaleMax;
  const items: MenuItem[] = [
    { label: 'Editar', icon: <Pencil />, onClick: () => openEditor({ kind: 'grade', id: item.id }) },
    ...(item.score === null ? [{ label: 'Poner nota', icon: <Check />, onClick: () => setQuick(true) }] : []),
    { label: 'Eliminar', icon: <Trash2 />, danger: true, separator: true, onClick: () => removeGrade(item, ctx.items) },
  ];
  return (
    <div className={cx('flex items-center gap-2', compact ? 'py-1.5' : 'py-2.5')} data-testid="grade-row">
      <button type="button" className="min-w-0 flex-1 text-left" onClick={() => openEditor({ kind: 'grade', id: item.id })}>
        <span className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
          <span className="min-w-0 truncate text-sm font-medium text-ink">{item.name || 'Sin nombre'}</span>
          <Badge>{label}</Badge>
          {item.score === null && (
            <Badge tone="warn" title="Una recuperación pendiente no cambia la nota">
              Pendiente · no cuenta todavía
            </Badge>
          )}
        </span>
        {item.date && <span className="mt-0.5 block text-xs text-muted">{fmtDate(item.date, 'd MMM yyyy')}</span>}
      </button>
      {quick ? (
        <QuickScore item={item} onDone={() => setQuick(false)} />
      ) : (
        <>
          {item.score === null ? (
            <Button size="sm" variant="soft" onClick={() => setQuick(true)}>
              Poner nota
            </Button>
          ) : (
            <ScoreBlock item={item} scaled={scaled} course={course} />
          )}
          <Menu items={items}>
            {(props) => (
              <IconButton label={`Opciones de ${item.name || 'la nota'}`} size="sm" {...props}>
                <Ellipsis className="size-4" />
              </IconButton>
            )}
          </Menu>
        </>
      )}
    </div>
  );
}

/* ───────────────────────────── Curso completo ───────────────────────────── */

function CourseView({
  ctx,
  onPeriodChange,
  onOpenCriteria,
  onOpenSimulator,
}: {
  ctx: GradeContext;
  onPeriodChange: (key: PeriodKey) => void;
  onOpenCriteria: (periodId?: ID) => void;
  onOpenSimulator: () => void;
}) {
  const { course, subject } = ctx;
  const g = subject.grading;
  const summary = useMemo(() => summarizeCourse(ctx), [ctx]);
  const warnings = useMemo(() => gradingWarnings(ctx).filter((w) => w.periodId === null), [ctx]);
  const detail = summary.detail;
  const usedById = new Map(detail.periods.map((r) => [r.periodId, r]));
  const countedWeight = detail.periods.filter((r) => r.counted).reduce((t, r) => t + r.weight, 0);
  const lastCounted = [...detail.periods].reverse().find((r) => r.counted);
  const target = subject.targetGrade;
  const shown = shownGrade(summary.provisional, course);

  const modeText =
    g.finalMode === 'continuous_last'
      ? 'Evaluación continua: la nota final es la de la última evaluación calificada.'
      : g.finalMode === 'continuous_recover'
        ? `Media ponderada con evaluación continua: aprobar una evaluación recupera las anteriores suspensas (pasan a contar como un ${fmtNum(course.passMark, 2, true)}).`
        : 'La nota final es la media ponderada de las evaluaciones con sus porcentajes.';

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-faint">
              {summary.provisional === null ? 'Nota final del curso' : summary.complete ? 'Nota final definitiva' : 'Nota final provisional'}
            </p>
            <p className={cx('tabular mt-0.5 text-[40px] font-bold leading-none', gradeToneClass(summary.provisional, course))} data-testid="course-grade">
              {fmtGrade(summary.provisional, course)}
            </p>
          </div>
          <div className="flex flex-col items-end gap-1.5">
            <StateBadge grade={summary.provisional} complete={summary.complete} />
            <Button size="sm" variant="ghost" icon={<FlaskConical className="size-4" />} onClick={onOpenSimulator}>
              Simular
            </Button>
          </div>
        </div>
        <p className="mt-2 text-[13px] text-muted">
          {summary.provisional === null
            ? 'Todavía no hay notas calificadas en ninguna evaluación.'
            : summary.complete
              ? 'Todas las evaluaciones están completamente calificadas.'
              : 'Calculada con lo calificado hasta ahora. Las evaluaciones y notas pendientes no cuentan como cero.'}
        </p>
        {summary.provisional !== null && (
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {!summary.complete && (
              <>
                <Stat label="Mínima" hint="Nota final si sacaras un 0 en todo lo que queda">
                  <GradeNumber value={summary.min} course={course} />
                </Stat>
                <Stat label="Máxima" hint={`Nota final si sacaras un ${fmtNum(course.scaleMax, 2, true)} en todo lo que queda`}>
                  <GradeNumber value={summary.max} course={course} />
                </Stat>
              </>
            )}
            <Stat label="Calificado" hint="Parte del curso que ya tiene nota">
              <span className="tabular">{pct(summary.gradedPct)}</span>
              <ProgressBar value={summary.gradedPct / 100} height={4} className="mt-1" label="Porcentaje del curso calificado" />
            </Stat>
            {target !== null && shown !== null && (
              <Stat label={`Objetivo ${fmtNum(target, 2, true)}`}>
                {shown >= target - 1e-9 ? <span className="text-ok">Cumplido</span> : <span className="text-warn">Faltan {fmtNum(target - shown, 2, true)}</span>}
              </Stat>
            )}
          </div>
        )}
      </Card>

      {detail.minFailed.length > 0 && g.minPeriodGrade !== null && (
        <Banner tone="danger" title="No alcanzas la nota mínima en alguna evaluación">
          Se exige al menos un {fmtNum(g.minPeriodGrade, 2, true)} en cada evaluación para hacer media. No llegas en{' '}
          {detail.minFailed.map((n) => `«${n}»`).join(', ')}, así que la nota final se limita a {fmtGrade(failCapOf(ctx), course)}.
        </Banner>
      )}
      {warnings.map((w, i) => (
        <Banner
          key={i}
          tone="warn"
          action={
            <Button size="sm" onClick={() => onOpenCriteria()}>
              Revisar
            </Button>
          }
        >
          <span className="text-ink">{w.message}</span>
        </Banner>
      ))}

      <Card padded={false}>
        <div className="px-4 pb-2 pt-4 sm:px-5">
          <h3 className="text-sm font-semibold text-ink">Evaluaciones</h3>
          <p className="mt-0.5 text-xs text-muted">{modeText}</p>
        </div>
        <div className="divide-y divide-line border-t border-line">
          {summary.periods.map((p) => {
            const period = course.periods.find((x) => x.id === p.periodId);
            if (!period) return null;
            const replacing = isReplacingFinal(period, subject);
            const used = usedById.get(p.periodId);
            const usedGrade = used?.grade ?? null;
            const contribution =
              used && used.counted && usedGrade !== null && countedWeight > 0 && g.finalMode !== 'continuous_last'
                ? (usedGrade * used.weight) / countedWeight
                : null;
            let role: string;
            if (replacing) {
              role = g.finalPeriodRule === 'replace' ? 'Sustituye a la media si tiene nota' : 'Sustituye a la media si es mayor';
            } else if (g.finalMode === 'continuous_last') {
              role = lastCounted?.periodId === p.periodId ? 'Es la última calificada: da la nota final' : p.provisional === null ? 'Sin notas todavía' : 'No cuenta (evaluación continua)';
            } else if (p.config.weight <= 0) {
              role = 'Peso 0 %: no cuenta';
            } else if (p.provisional === null) {
              role = `Peso ${pct(p.config.weight)} · sin notas: no cuenta todavía`;
            } else {
              role = `Peso ${pct(p.config.weight)}${contribution !== null ? ` · aporta ${fmtNum(contribution, 2)} puntos` : ''}`;
            }
            return (
              <button
                key={p.periodId}
                type="button"
                className="flex w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-surface-2 sm:px-5"
                onClick={() => onPeriodChange(p.periodId)}
                data-testid="course-period-row"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="truncate text-sm font-medium text-ink">{period.name}</span>
                    {used?.adjusted && (
                      <Badge tone="accent" title="Recuperada al aprobar una evaluación posterior">
                        Recuperada: cuenta {fmtNum(usedGrade, 2, true)}
                      </Badge>
                    )}
                    {replacing && p.provisional !== null && <Badge tone={detail.finalApplied ? 'ok' : 'neutral'}>{detail.finalApplied ? 'Aplicada' : 'No aplicada'}</Badge>}
                  </div>
                  <p className="mt-0.5 text-xs text-muted">{role}</p>
                </div>
                <div className="shrink-0 text-right leading-tight">
                  <GradeNumber value={p.provisional} course={course} className="text-lg" />
                  {p.provisional !== null && (
                    <p className="text-[10px] font-medium uppercase tracking-wide text-faint">{p.complete ? 'Definitiva' : 'Provisional'}</p>
                  )}
                </div>
              </button>
            );
          })}
          {summary.periods.length === 0 && <p className="px-5 py-4 text-sm text-muted">Este curso no tiene evaluaciones definidas.</p>}
        </div>
      </Card>

      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="ghost" icon={<SlidersHorizontal className="size-4" />} onClick={() => onOpenCriteria()}>
          Criterios de evaluación
        </Button>
        <span className="self-center text-xs text-faint">
          {pluralize(ctx.items.filter((i) => i.score !== null).length, 'nota calificada', 'notas calificadas')} ·{' '}
          {pluralize(ctx.items.filter((i) => i.score === null).length, 'pendiente', 'pendientes')}
        </span>
      </div>
    </div>
  );
}
