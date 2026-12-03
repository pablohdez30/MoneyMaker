import { useMemo, useState } from 'react';
import { CalendarDays, Trash2 } from 'lucide-react';
import { Banner, Button, DateField, Field, Input, Modal, NumberInput, Select, SubjectSelect, Switch, Textarea } from '@/components/ui';
import { todayISO } from '@/lib/dates';
import { fmtNum } from '@/lib/format';
import { deleteGrade, saveGrade } from '@/state/actions';
import { newGrade } from '@/state/defaults';
import { useData } from '@/state/store';
import { toast, type EditorProps } from '@/state/ui';
import type { GradeItem, ID } from '@/types';
import { defaultPeriodId, fmtRaw, pct } from './shared';

type RecoveryKind = 'none' | 'item' | 'period';

/** Alta y edición de una nota (o de una recuperación). */
export function GradeEditor({ request, onClose }: EditorProps<'grade'>) {
  const subjects = useData((s) => s.subjects);
  const courses = useData((s) => s.courses);
  const grades = useData((s) => s.grades);
  const exams = useData((s) => s.exams);
  const activeCourseId = useData((s) => s.settings.activeCourseId);

  const existing = useMemo(() => (request.id ? grades.find((g) => g.id === request.id) : undefined), [request.id, grades]);
  const isNew = !existing;

  const [form, setForm] = useState<GradeItem>(() => {
    if (existing) return existing;
    const d = request.defaults ?? {};
    let subjectId = d.subjectId ?? '';
    if (!subjectId) {
      const candidates = subjects.filter((s) => s.courseId === activeCourseId && !s.archived);
      if (candidates.length === 1) subjectId = candidates[0].id;
    }
    const subject = subjects.find((s) => s.id === subjectId);
    const course = courses.find((c) => c.id === subject?.courseId);
    let periodId = d.periodId ?? '';
    if (subject && course && !subject.grading.periods[periodId]) {
      periodId = defaultPeriodId(course, subject, grades.filter((g) => g.subjectId === subject.id)) ?? '';
    }
    const isPeriodRecovery = d.recovery?.target === 'period';
    const categories = subject?.grading.periods[periodId]?.categories ?? [];
    const categoryId = isPeriodRecovery ? null : d.categoryId && categories.some((c) => c.id === d.categoryId) ? d.categoryId : (categories[0]?.id ?? null);
    return newGrade({
      date: todayISO(),
      maxScore: course?.scaleMax ?? 10,
      ...d,
      subjectId,
      periodId,
      categoryId,
    });
  });
  const [touched, setTouched] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const subject = subjects.find((s) => s.id === form.subjectId);
  const course = courses.find((c) => c.id === subject?.courseId);
  const periods = course && subject ? course.periods.filter((p) => subject.grading.periods[p.id]) : [];
  const categories = subject?.grading.periods[form.periodId]?.categories ?? [];
  const category = categories.find((c) => c.id === form.categoryId);
  const recoveryKind: RecoveryKind = form.recovery ? form.recovery.target : 'none';
  const linkedExam = form.examId ? exams.find((e) => e.id === form.examId) : undefined;

  // Notas de la misma evaluación que se pueden recuperar.
  const recoverable = grades.filter((g) => g.subjectId === form.subjectId && g.periodId === form.periodId && !g.recovery && g.id !== form.id);

  const set = (patch: Partial<GradeItem>) => {
    setForm((f) => ({ ...f, ...patch }));
    setTouched(true);
  };

  const changeSubject = (id: ID | null) => {
    const s = subjects.find((x) => x.id === id);
    const c = courses.find((x) => x.id === s?.courseId);
    const periodId = s && c ? (defaultPeriodId(c, s, grades.filter((g) => g.subjectId === s.id)) ?? '') : '';
    set({
      subjectId: id ?? '',
      periodId,
      categoryId: s?.grading.periods[periodId]?.categories[0]?.id ?? null,
      maxScore: c?.scaleMax ?? form.maxScore,
      recovery: null,
    });
  };

  const changePeriod = (periodId: ID) => {
    const cats = subject?.grading.periods[periodId]?.categories ?? [];
    // Al cambiar de evaluación se conserva la categoría con el mismo nombre, si existe.
    const same = category ? cats.find((c) => c.name.trim().toLowerCase() === category.name.trim().toLowerCase()) : undefined;
    set({
      periodId,
      categoryId: form.recovery?.target === 'period' ? null : (same?.id ?? cats[0]?.id ?? null),
      recovery: form.recovery?.target === 'item' ? { target: 'item', itemId: null } : form.recovery,
    });
  };

  const changeRecovery = (kind: RecoveryKind) => {
    if (kind === 'none') set({ recovery: null, categoryId: form.categoryId ?? categories[0]?.id ?? null });
    else if (kind === 'period') set({ recovery: { target: 'period', itemId: null }, categoryId: null, weight: null });
    else {
      const first = recoverable.find((g) => g.score !== null && course && (g.score / (g.maxScore || 1)) * course.scaleMax < course.passMark) ?? recoverable[0];
      set({ recovery: { target: 'item', itemId: first?.id ?? null }, categoryId: first?.categoryId ?? form.categoryId, weight: null });
    }
  };

  const max = form.maxScore;
  const errors = {
    subject: !subject ? 'Elige una asignatura.' : null,
    name: form.name.trim() === '' ? 'Escribe un nombre.' : null,
    period: subject && !subject.grading.periods[form.periodId] ? 'Elige una evaluación.' : null,
    category:
      subject && recoveryKind === 'none' && !category
        ? categories.length === 0
          ? 'Esta evaluación no tiene categorías. Créalas en la pestaña Criterios.'
          : 'Elige una categoría.'
        : null,
    recovery: recoveryKind === 'item' && !recoverable.some((g) => g.id === form.recovery?.itemId) ? 'Elige la nota que se recupera.' : null,
    max: !(max > 0) ? 'La nota máxima debe ser mayor que 0.' : null,
    score:
      form.score !== null && (form.score < 0 || (max > 0 && form.score > max))
        ? `La nota debe estar entre 0 y ${fmtRaw(max > 0 ? max : 0)}.`
        : null,
    weight: form.weight !== null && form.weight < 0 ? 'El peso no puede ser negativo.' : null,
  };
  const hasErrors = Object.values(errors).some(Boolean);
  const show = (e: string | null) => (submitted ? e : null);

  const save = () => {
    setSubmitted(true);
    if (hasErrors) return;
    const custom = recoveryKind === 'none' && category?.itemWeighting === 'custom';
    const target = recoveryKind === 'item' ? recoverable.find((g) => g.id === form.recovery?.itemId) : undefined;
    saveGrade({
      ...form,
      name: form.name.trim(),
      notes: form.notes.trim(),
      categoryId: recoveryKind === 'period' ? null : recoveryKind === 'item' ? (target?.categoryId ?? form.categoryId) : form.categoryId,
      weight: custom ? form.weight : null,
    });
    toast(isNew ? (form.score === null ? 'Nota pendiente añadida' : 'Nota añadida') : 'Nota guardada', { type: 'success' });
    onClose();
  };

  const remove = () => {
    if (!existing) return;
    const linked = grades.filter((g) => g.recovery?.target === 'item' && g.recovery.itemId === existing.id);
    deleteGrade(existing.id);
    toast('Nota eliminada', {
      action: {
        label: 'Deshacer',
        onClick: () => {
          saveGrade(existing);
          for (const g of linked) saveGrade(g);
        },
      },
    });
    onClose();
  };

  const scaled = course && form.score !== null && max > 0 ? (form.score / max) * course.scaleMax : null;
  const otherScale = course ? Math.abs(max - course.scaleMax) > 1e-9 : false;

  // Peso efectivo orientativo cuando la categoría usa peso propio.
  const customInfo = (() => {
    if (!category || category.itemWeighting !== 'custom' || recoveryKind !== 'none') return null;
    const others = grades
      .filter((g) => g.subjectId === form.subjectId && g.periodId === form.periodId && g.categoryId === category.id && !g.recovery && g.id !== form.id)
      .reduce((t, g) => t + Math.max(0, g.weight ?? 0), 0);
    const own = Math.max(0, form.weight ?? 0);
    const sum = others + own;
    return { others, sum };
  })();

  return (
    <Modal
      open
      onClose={onClose}
      title={isNew ? (recoveryKind !== 'none' ? 'Nueva recuperación' : 'Nueva nota') : 'Editar nota'}
      subtitle={subject?.name}
      confirmClose={touched}
      footer={
        <>
          {!isNew && (
            <Button variant="danger" icon={<Trash2 className="size-4" />} onClick={remove} className="mr-auto">
              Eliminar
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" onClick={save}>
            Guardar
          </Button>
        </>
      }
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        {linkedExam && (
          <Banner tone="info">
            <span className="inline-flex items-center gap-1.5 text-ink">
              <CalendarDays className="size-3.5" aria-hidden /> Vinculada al examen «{linkedExam.title || 'sin título'}».
            </span>{' '}
            Si cambias la fecha del examen en el calendario, esta nota se actualiza sola.
          </Banner>
        )}

        {(isNew && !request.defaults?.subjectId) || !subject ? (
          <Field label="Asignatura" error={show(errors.subject)} htmlFor="grade-subject">
            <SubjectSelect id="grade-subject" value={form.subjectId || null} onChange={changeSubject} allowNone={false} noneLabel="Elige una asignatura" />
          </Field>
        ) : null}

        <Field label="Nombre" error={show(errors.name)} htmlFor="grade-name">
          <Input
            id="grade-name"
            autoFocus={isNew}
            value={form.name}
            placeholder="Examen del tema 3, trabajo, práctica…"
            onChange={(e) => set({ name: e.target.value })}
            invalid={!!show(errors.name)}
          />
        </Field>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Nota" hint={form.score === null ? 'Vacía = pendiente (no cuenta como cero).' : otherScale && scaled !== null && course ? `Equivale a un ${fmtNum(scaled, 2)} sobre ${fmtRaw(course.scaleMax)}.` : undefined} error={show(errors.score)} htmlFor="grade-score">
            <NumberInput
              id="grade-score"
              value={form.score}
              onChange={(v) => set({ score: v })}
              min={0}
              max={max > 0 ? max : undefined}
              placeholder="Pendiente"
              invalid={!!show(errors.score)}
            />
          </Field>
          <Field label="Nota máxima" error={show(errors.max)} htmlFor="grade-max">
            <NumberInput id="grade-max" value={form.maxScore} onChange={(v) => set({ maxScore: v ?? 0 })} min={0.01} invalid={!!show(errors.max)} />
          </Field>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Evaluación" error={show(errors.period)} htmlFor="grade-period">
            <Select id="grade-period" value={form.periodId} onChange={(e) => changePeriod(e.target.value)} disabled={!subject}>
              {!subject?.grading.periods[form.periodId] && <option value="">Elige una evaluación</option>}
              {periods.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </Field>
          {recoveryKind === 'none' && (
            <Field label="Categoría" error={show(errors.category)} htmlFor="grade-category">
              <Select id="grade-category" value={form.categoryId ?? ''} onChange={(e) => set({ categoryId: e.target.value || null })} disabled={categories.length === 0}>
                {!category && <option value="">{categories.length === 0 ? 'Sin categorías' : 'Elige una categoría'}</option>}
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name || 'Sin nombre'} ({pct(c.weight)})
                  </option>
                ))}
              </Select>
            </Field>
          )}
        </div>

        {customInfo && category && (
          <Field
            label={`Peso dentro de «${category.name}»`}
            error={show(errors.weight)}
            hint={
              `Se reparte dentro de la categoría (${pct(category.weight)} de la evaluación), así que no se cuenta dos veces. ` +
              (customInfo.sum > 0 && form.weight !== null
                ? `Con este peso la nota vale un ${pct((category.weight * Math.max(0, form.weight)) / customInfo.sum)} de la evaluación${Math.abs(customInfo.sum - 100) > 0.05 ? ` (los pesos de la categoría suman ${pct(customInfo.sum)})` : ''}.`
                : `Las demás notas de la categoría suman ${pct(customInfo.others)}.`)
            }
            htmlFor="grade-weight"
          >
            <NumberInput id="grade-weight" value={form.weight} onChange={(v) => set({ weight: v })} min={0} max={100} suffix="%" placeholder="p. ej. 50" />
          </Field>
        )}

        <Field label="Fecha" htmlFor="grade-date">
          <DateField id="grade-date" value={form.date} onChange={(d) => set({ date: d })} />
        </Field>

        <div className="rounded-xl border border-line p-3">
          <Switch
            checked={recoveryKind !== 'none'}
            onChange={(on) => changeRecovery(on ? (recoverable.length > 0 ? 'item' : 'period') : 'none')}
            label="Es una recuperación"
            description="Recupera una nota concreta o la evaluación completa, según las reglas de la asignatura."
          />
          {recoveryKind !== 'none' && (
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <Field label="Recupera" htmlFor="grade-rec-kind">
                <Select id="grade-rec-kind" value={recoveryKind} onChange={(e) => changeRecovery(e.target.value as RecoveryKind)}>
                  <option value="item" disabled={recoverable.length === 0}>
                    Una nota concreta
                  </option>
                  <option value="period">La evaluación completa</option>
                </Select>
              </Field>
              {recoveryKind === 'item' && (
                <Field label="Nota que se recupera" error={show(errors.recovery)} htmlFor="grade-rec-item">
                  <Select
                    id="grade-rec-item"
                    value={form.recovery?.itemId ?? ''}
                    onChange={(e) => {
                      const target = recoverable.find((g) => g.id === e.target.value);
                      set({ recovery: { target: 'item', itemId: e.target.value || null }, categoryId: target?.categoryId ?? form.categoryId });
                    }}
                  >
                    {!recoverable.some((g) => g.id === form.recovery?.itemId) && <option value="">Elige una nota</option>}
                    {recoverable.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name || 'Sin nombre'}
                        {g.score !== null ? ` (${fmtRaw(g.score)}/${fmtRaw(g.maxScore)})` : ' (pendiente)'}
                      </option>
                    ))}
                  </Select>
                </Field>
              )}
            </div>
          )}
        </div>

        <Field label="Observaciones" htmlFor="grade-notes">
          <Textarea id="grade-notes" value={form.notes} rows={2} placeholder="Comentarios del profesor, qué repasar…" onChange={(e) => set({ notes: e.target.value })} />
        </Field>
        {/* Permite guardar con Intro desde cualquier campo */}
        <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
      </form>
    </Modal>
  );
}
