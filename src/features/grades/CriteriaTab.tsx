import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, CircleCheck, Copy, Plus, Settings, Trash2, TriangleAlert } from 'lucide-react';
import {
  Banner,
  Button,
  Card,
  Field,
  IconButton,
  Input,
  Menu,
  NumberInput,
  Select,
  cx,
  type MenuItem,
} from '@/components/ui';
import { fmtNum, pluralize, uid } from '@/lib/format';
import { failCapOf, gradingWarnings, summarizeCourse, summarizePeriod, type GradeContext } from '@/lib/grades';
import { saveSubject } from '@/state/actions';
import { CATEGORY_PRESETS, newCategory } from '@/state/defaults';
import { getData } from '@/state/store';
import { confirmDialog, toast } from '@/state/ui';
import type { FinalMode, FinalPeriodRule, GradeCategory, GradingConfig, ID, PeriodConfig, RecoveryMode } from '@/types';
import { GradeNumber, isReplacingFinal, pct, shortPeriodName } from './shared';

const SAVE_DELAY = 500;
const norm = (s: string) => s.trim().toLocaleLowerCase('es');

/**
 * Criterios de evaluación de la asignatura. Los cambios se guardan solos (con
 * un pequeño retardo para no escribir en cada pulsación) y siempre al salir.
 */
export function CriteriaTab({ ctx, periodId }: { ctx: GradeContext; periodId: ID }) {
  const { course, subject } = ctx;
  const [draft, setDraft] = useState<GradingConfig>(subject.grading);
  const [saved, setSaved] = useState(true);
  const draftRef = useRef(draft);
  const dirtyRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const subjectId = subject.id;

  const flush = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    if (!dirtyRef.current) return;
    dirtyRef.current = false;
    const current = getData().subjects.find((s) => s.id === subjectId);
    if (current) saveSubject({ ...current, grading: draftRef.current });
    setSaved(true);
  }, [subjectId]);

  const update = useCallback(
    (fn: (g: GradingConfig) => GradingConfig, immediate = false) => {
      const next = fn(draftRef.current);
      draftRef.current = next;
      dirtyRef.current = true;
      setDraft(next);
      setSaved(false);
      if (timerRef.current) clearTimeout(timerRef.current);
      if (immediate) flush();
      else timerRef.current = setTimeout(flush, SAVE_DELAY);
    },
    [flush],
  );

  // Cambios llegados de fuera (otro dispositivo, otra pestaña) cuando no se está editando.
  useEffect(() => {
    if (!dirtyRef.current) {
      draftRef.current = subject.grading;
      setDraft(subject.grading);
    }
  }, [subject.grading]);

  // Nunca se pierde lo escrito: se guarda al salir de la pantalla o al ocultar la app.
  useEffect(() => {
    const onHide = () => flush();
    window.addEventListener('pagehide', onHide);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      window.removeEventListener('pagehide', onHide);
      document.removeEventListener('visibilitychange', onHide);
      flush();
    };
  }, [flush]);

  const draftCtx: GradeContext = useMemo(() => ({ ...ctx, subject: { ...subject, grading: draft } }), [ctx, subject, draft]);
  const warnings = useMemo(() => gradingWarnings(draftCtx), [draftCtx]);
  const period = course.periods.find((p) => p.id === periodId);
  const config: PeriodConfig = draft.periods[periodId] ?? { weight: 0, categories: [] };
  const preview = useMemo(() => summarizePeriod(draftCtx, periodId), [draftCtx, periodId]);
  const coursePreview = useMemo(() => summarizeCourse(draftCtx), [draftCtx]);

  if (!period) return null;

  const setPeriod = (pid: ID, fn: (c: PeriodConfig) => PeriodConfig, immediate = false) =>
    update((g) => ({ ...g, periods: { ...g.periods, [pid]: fn(g.periods[pid] ?? { weight: 0, categories: [] }) } }), immediate);
  const setCategory = (catId: ID, patch: Partial<GradeCategory>) =>
    setPeriod(periodId, (c) => ({ ...c, categories: c.categories.map((x) => (x.id === catId ? { ...x, ...patch } : x)) }));

  const total = config.categories.reduce((t, c) => t + Math.max(0, c.weight), 0);
  const totalOk = Math.abs(total - 100) < 0.05;
  const gradesIn = (catId: ID) => ctx.items.filter((g) => g.periodId === periodId && g.categoryId === catId).length;

  const addCategory = (name: string) => {
    const remaining = Math.max(0, Math.round((100 - total) * 100) / 100);
    setPeriod(periodId, (c) => ({ ...c, categories: [...c.categories, newCategory(name, remaining)] }), true);
  };

  const removeCategory = async (cat: GradeCategory) => {
    const n = gradesIn(cat.id);
    if (n > 0) {
      const ok = await confirmDialog({
        title: `¿Eliminar «${cat.name || 'la categoría'}»?`,
        message: `También se eliminarán ${n === 1 ? 'la nota que contiene' : `las ${n} notas que contiene`}. Si solo quieres que no cuente, pon su peso a 0 %.`,
        confirmLabel: 'Eliminar categoría y notas',
        danger: true,
      });
      if (!ok) return;
    }
    setPeriod(periodId, (c) => ({ ...c, categories: c.categories.filter((x) => x.id !== cat.id) }), true);
  };

  /** Copia categorías y pesos al resto de evaluaciones normales, conservando las notas de las categorías con el mismo nombre. */
  const copyToOthers = async () => {
    const targets = course.periods.filter((p) => p.kind === 'regular' && p.id !== periodId && draft.periods[p.id]);
    if (targets.length === 0) return;
    const names = new Set(config.categories.map((c) => norm(c.name)));
    let lost = 0;
    for (const t of targets) {
      for (const c of draft.periods[t.id].categories) {
        if (!names.has(norm(c.name))) lost += ctx.items.filter((g) => g.periodId === t.id && g.categoryId === c.id).length;
      }
    }
    const ok = await confirmDialog({
      title: 'Copiar criterios a las demás evaluaciones',
      message:
        `Las categorías y pesos de «${period.name}» se copiarán a: ${targets.map((t) => t.name).join(', ')}.\n` +
        'Las notas de las categorías con el mismo nombre se conservan.' +
        (lost > 0 ? `\n\nAtención: se ${lost === 1 ? 'eliminará 1 nota' : `eliminarán ${lost} notas`} de categorías que dejan de existir.` : ''),
      confirmLabel: 'Copiar',
      danger: lost > 0,
    });
    if (!ok) return;
    update((g) => {
      const periods = { ...g.periods };
      for (const t of targets) {
        const existing = periods[t.id].categories;
        const used = new Set<ID>();
        periods[t.id] = {
          ...periods[t.id],
          categories: config.categories.map((c) => {
            const match = existing.find((e) => norm(e.name) === norm(c.name) && !used.has(e.id));
            if (match) used.add(match.id);
            return { ...c, id: match?.id ?? uid() };
          }),
        };
      }
      return { ...g, periods };
    }, true);
    toast('Criterios copiados', { type: 'success' });
  };

  const usedNames = new Set(config.categories.map((c) => norm(c.name)));
  const addItems: MenuItem[] = [
    ...CATEGORY_PRESETS.filter((n) => !usedNames.has(norm(n))).map((name) => ({ label: name, onClick: () => addCategory(name) })),
    { label: 'Categoría personalizada…', icon: <Plus />, separator: true, onClick: () => addCategory('') },
  ];

  const replacing = isReplacingFinal(period, { ...subject, grading: draft });
  const weightedPeriods = course.periods.filter((p) => draft.periods[p.id] && !isReplacingFinal(p, { ...subject, grading: draft }));
  const periodTotal = weightedPeriods.reduce((t, p) => t + Math.max(0, draft.periods[p.id].weight), 0);
  const periodTotalOk = Math.abs(periodTotal - 100) < 0.05;
  const hasFinalPeriod = course.periods.some((p) => p.kind === 'final');
  const canCopy = period.kind === 'regular' && course.periods.some((p) => p.kind === 'regular' && p.id !== periodId);

  return (
    <div className="space-y-4">
      <p className="flex items-center gap-1.5 text-xs text-muted" aria-live="polite">
        {saved ? <CircleCheck className="size-3.5 text-ok" aria-hidden /> : <span className="size-2 animate-pulse rounded-full bg-warn" aria-hidden />}
        {saved ? 'Los cambios se guardan automáticamente.' : 'Guardando…'}
      </p>

      {warnings.map((w, i) => (
        <Banner key={i} tone="warn">
          <span className="text-ink">{w.message}</span>
        </Banner>
      ))}

      {/* Categorías de la evaluación */}
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="text-[15px] font-semibold text-ink">Cómo se evalúa · {period.name}</h3>
            <p className="mt-0.5 text-xs text-muted">Reparte el 100 % de la evaluación entre sus categorías (exámenes, trabajos, actividades…).</p>
          </div>
          {preview.provisional !== null && (
            <div className="shrink-0 text-right leading-tight">
              <GradeNumber value={preview.provisional} course={course} className="text-lg" />
              <p className="text-[10px] font-medium uppercase tracking-wide text-faint">Nota con estos criterios</p>
            </div>
          )}
        </div>

        <div className="mt-3 space-y-3">
          {config.categories.map((cat) => {
            const n = gradesIn(cat.id);
            return (
              <div key={cat.id} className="relative rounded-xl border border-line p-3" data-testid="criteria-category">
                <IconButton
                  label={`Eliminar ${cat.name || 'categoría'}`}
                  size="sm"
                  className="absolute right-1.5 top-1.5"
                  onClick={() => void removeCategory(cat)}
                >
                  <Trash2 className="size-4" />
                </IconButton>
                <div className="grid grid-cols-2 items-start gap-x-2 gap-y-3 sm:grid-cols-12">
                  <Field label="Categoría" className="order-1 col-span-2 sm:order-none sm:col-span-9">
                    <Input
                      value={cat.name}
                      placeholder="Nombre (p. ej. Exámenes)"
                      onChange={(e) => setCategory(cat.id, { name: e.target.value })}
                      aria-label="Nombre de la categoría"
                    />
                  </Field>
                  <Field label="Peso" className="order-2 sm:order-none sm:col-span-3">
                    <NumberInput
                      value={cat.weight}
                      onChange={(v) => setCategory(cat.id, { weight: Math.max(0, v ?? 0) })}
                      min={0}
                      max={100}
                      suffix="%"
                      aria-label={`Peso de ${cat.name || 'la categoría'}`}
                    />
                  </Field>
                  <Field label="Reparto entre sus notas" className="order-4 col-span-2 sm:order-none sm:col-span-6">
                    <Select
                      value={cat.itemWeighting}
                      onChange={(e) => setCategory(cat.id, { itemWeighting: e.target.value as GradeCategory['itemWeighting'] })}
                      aria-label={`Reparto entre las notas de ${cat.name || 'la categoría'}`}
                    >
                      <option value="equal">Todas las notas valen lo mismo</option>
                      <option value="custom">Peso propio por nota</option>
                    </Select>
                  </Field>
                  <Field label="Nota mínima" className="order-3 sm:order-none sm:col-span-3">
                    <NumberInput
                      value={cat.minGrade}
                      onChange={(v) => setCategory(cat.id, { minGrade: v })}
                      min={0}
                      max={course.scaleMax}
                      placeholder="Sin mínimo"
                      aria-label={`Nota mínima de ${cat.name || 'la categoría'}`}
                    />
                  </Field>
                  <Field label="El mínimo se exige a" className="order-5 col-span-2 sm:order-none sm:col-span-3">
                    <Select
                      value={cat.minScope}
                      disabled={cat.minGrade === null}
                      onChange={(e) => setCategory(cat.id, { minScope: e.target.value as GradeCategory['minScope'] })}
                      aria-label={`A qué se exige el mínimo de ${cat.name || 'la categoría'}`}
                    >
                      <option value="average">La media</option>
                      <option value="each">Cada nota</option>
                    </Select>
                  </Field>
                </div>
                <p className="mt-2 text-xs text-faint">
                  {cat.itemWeighting === 'custom'
                    ? `Cada nota lleva su propio porcentaje, que se reparte DENTRO de la categoría: el ${pct(cat.weight)} de la categoría se aplica una sola vez, nunca se cuenta dos veces.`
                    : `Su ${pct(cat.weight)} se reparte a partes iguales entre las notas que tenga.`}{' '}
                  {n > 0 ? `Tiene ${pluralize(n, 'nota', 'notas')}.` : 'Aún no tiene notas.'}
                  {cat.minGrade !== null &&
                    ` Si no se llega al ${fmtNum(cat.minGrade, 2, true)}, la evaluación se limita a ${fmtNum(failCapOf(draftCtx), 2, true)}.`}
                </p>
              </div>
            );
          })}
          {config.categories.length === 0 && (
            <p className="rounded-xl border border-dashed border-line-strong px-4 py-5 text-center text-sm text-muted">
              Esta evaluación aún no tiene categorías. Añade la primera.
            </p>
          )}
        </div>

        {/* Suma en vivo */}
        {config.categories.length > 0 && (
          <div
            className={cx(
              'mt-3 flex items-center gap-2 rounded-xl px-3 py-2 text-[13px] font-medium',
              totalOk ? 'bg-ok/10 text-ok' : 'bg-warn/10 text-warn',
            )}
            role="status"
            data-testid="category-total"
          >
            {totalOk ? <Check className="size-4 shrink-0" aria-hidden /> : <TriangleAlert className="size-4 shrink-0" aria-hidden />}
            <span>
              Las categorías suman {pct(total)}
              {!totalOk &&
                (total < 100 ? ` · faltan ${pct(100 - total)} para llegar al 100 %` : ` · sobran ${pct(total - 100)}`) +
                  '. Mientras tanto se reparten proporcionalmente.'}
            </span>
          </div>
        )}

        <div className="mt-3 flex flex-wrap gap-2">
          <Menu items={addItems} align="start">
            {(props) => (
              <Button size="sm" variant="soft" icon={<Plus className="size-4" />} {...props}>
                Añadir categoría
              </Button>
            )}
          </Menu>
          {canCopy && config.categories.length > 0 && (
            <Button size="sm" variant="ghost" icon={<Copy className="size-4" />} onClick={() => void copyToOthers()}>
              Copiar a las demás evaluaciones
            </Button>
          )}
        </div>
      </Card>

      {/* Nota final del curso */}
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="text-[15px] font-semibold text-ink">Nota final del curso</h3>
            <p className="mt-0.5 text-xs text-muted">Reglas generales de la asignatura: cómo se combinan las evaluaciones.</p>
          </div>
          {coursePreview.provisional !== null && (
            <div className="shrink-0 text-right leading-tight">
              <GradeNumber value={coursePreview.provisional} course={course} className="text-lg" />
              <p className="text-[10px] font-medium uppercase tracking-wide text-faint">Nota final con estas reglas</p>
            </div>
          )}
        </div>

        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <Field
            label="Cálculo de la nota final"
            hint={
              draft.finalMode === 'weighted'
                ? 'Cada evaluación cuenta según su porcentaje.'
                : draft.finalMode === 'continuous_last'
                  ? 'La nota final es la de la última evaluación que tenga notas.'
                  : `Media ponderada, pero aprobar una evaluación recupera las anteriores suspensas (cuentan como un ${fmtNum(course.passMark, 2, true)}).`
            }
          >
            <Select value={draft.finalMode} onChange={(e) => update((g) => ({ ...g, finalMode: e.target.value as FinalMode }), true)}>
              <option value="weighted">Media ponderada de las evaluaciones</option>
              <option value="continuous_last">Evaluación continua: cuenta la última evaluación</option>
              <option value="continuous_recover">Evaluación continua: aprobar recupera las anteriores</option>
            </Select>
          </Field>
          {hasFinalPeriod && (
            <Field
              label="Evaluación final (ordinaria)"
              hint={
                draft.finalPeriodRule === 'weighted'
                  ? 'Pondera como una evaluación más, con su propio porcentaje.'
                  : 'No pondera: solo interviene si le pones alguna nota.'
              }
            >
              <Select
                value={draft.finalPeriodRule}
                onChange={(e) => update((g) => ({ ...g, finalPeriodRule: e.target.value as FinalPeriodRule }), true)}
              >
                <option value="replace_if_higher">Sustituye a la media si es mayor</option>
                <option value="replace">Sustituye siempre a la media</option>
                <option value="weighted">Pondera como una evaluación más</option>
              </Select>
            </Field>
          )}
        </div>

        {/* Peso de cada evaluación */}
        <div className="mt-4">
          <p className="mb-1.5 text-[13px] font-medium text-muted">Peso de cada evaluación en la nota final</p>
          {draft.finalMode === 'continuous_last' ? (
            <p className="text-xs text-faint">Con «cuenta la última evaluación» los porcentajes no se usan.</p>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {weightedPeriods.map((p) => (
                  <Field key={p.id} label={<span title={p.name}>{shortPeriodName(p.name)}</span>}>
                    <NumberInput
                      value={draft.periods[p.id].weight}
                      onChange={(v) => setPeriod(p.id, (c) => ({ ...c, weight: Math.max(0, v ?? 0) }))}
                      min={0}
                      max={100}
                      suffix="%"
                      aria-label={`Peso de ${p.name}`}
                    />
                  </Field>
                ))}
              </div>
              <div
                className={cx(
                  'mt-2 flex items-center gap-2 rounded-xl px-3 py-2 text-[13px] font-medium',
                  periodTotalOk ? 'bg-ok/10 text-ok' : 'bg-warn/10 text-warn',
                )}
                role="status"
                data-testid="period-total"
              >
                {periodTotalOk ? <Check className="size-4 shrink-0" aria-hidden /> : <TriangleAlert className="size-4 shrink-0" aria-hidden />}
                <span>
                  Las evaluaciones suman {pct(periodTotal)}
                  {!periodTotalOk && '. Mientras tanto se reparten proporcionalmente.'}
                </span>
              </div>
              {replacing && <p className="mt-2 text-xs text-faint">«{period.name}» no tiene porcentaje porque sustituye a la media en lugar de ponderar.</p>}
            </>
          )}
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <Field label="Nota mínima por evaluación para hacer media" hint="Déjalo vacío si no se exige ninguna.">
            <NumberInput
              value={draft.minPeriodGrade}
              onChange={(v) => update((g) => ({ ...g, minPeriodGrade: v }))}
              min={0}
              max={course.scaleMax}
              placeholder="Sin mínimo"
              aria-label="Nota mínima por evaluación"
            />
          </Field>
          <Field label="Nota máxima si no se alcanza un mínimo" hint="Tope de la nota cuando falla un mínimo obligatorio (de categoría o de evaluación).">
            <NumberInput
              value={draft.failCap}
              onChange={(v) => update((g) => ({ ...g, failCap: v }))}
              min={0}
              max={course.scaleMax}
              placeholder={`Por defecto: ${fmtNum(failCapOf({ ...draftCtx, subject: { ...draftCtx.subject, grading: { ...draft, failCap: null } } }), 2, true)}`}
              aria-label="Nota máxima si no se alcanza un mínimo"
            />
          </Field>
          <Field
            label="Recuperaciones"
            hint={
              draft.recovery.mode === 'best'
                ? 'Nunca perjudica: se queda con la nota más alta.'
                : draft.recovery.mode === 'replace'
                  ? 'La nota original deja de contar.'
                  : 'Media aritmética entre la nota original y la de la recuperación.'
            }
          >
            <Select
              value={draft.recovery.mode}
              onChange={(e) => update((g) => ({ ...g, recovery: { ...g.recovery, mode: e.target.value as RecoveryMode } }), true)}
            >
              <option value="best">Cuenta la mejor de las dos notas</option>
              <option value="replace">La recuperación sustituye a la original</option>
              <option value="average">Media entre la original y la recuperación</option>
            </Select>
          </Field>
          <Field label="Nota máxima de una recuperación" hint="Por ejemplo, 5 si recuperando solo se puede aprobar.">
            <NumberInput
              value={draft.recovery.cap}
              onChange={(v) => update((g) => ({ ...g, recovery: { ...g.recovery, cap: v } }))}
              min={0}
              max={course.scaleMax}
              placeholder="Sin límite"
              aria-label="Nota máxima de una recuperación"
            />
          </Field>
        </div>
      </Card>

      <Card className="flex flex-wrap items-center gap-3">
        <Settings className="size-5 shrink-0 text-muted" aria-hidden />
        <p className="min-w-0 flex-1 text-[13px] text-muted">
          La escala ({fmtNum(course.scaleMax, 2, true)}), la nota de aprobado ({fmtNum(course.passMark, 2, true)}), el redondeo, los decimales y las
          evaluaciones del curso se configuran en Ajustes y valen para todas las asignaturas.
        </p>
        <Link
          to="/ajustes?seccion=curso"
          className="inline-flex h-8 shrink-0 items-center rounded-lg border border-line bg-surface px-2.5 text-[13px] font-medium text-ink shadow-card transition hover:bg-surface-2"
        >
          Ajustes del curso
        </Link>
      </Card>
    </div>
  );
}
