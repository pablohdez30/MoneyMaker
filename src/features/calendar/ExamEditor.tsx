/** Editor de exámenes: fecha, temario que entra, plan de estudio y vínculo con Notas. */
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, GraduationCap, Trash2, Unlink } from 'lucide-react';
import {
  Badge,
  Banner,
  Button,
  Checkbox,
  DateField,
  Field,
  Input,
  Modal,
  NumberInput,
  ReminderEditor,
  Select,
  SubjectSelect,
  Switch,
  Textarea,
  TimeField,
} from '@/components/ui';
import { isHHMM, isISODate } from '@/lib/dates';
import { fmtNum } from '@/lib/format';
import { topicStatusInfo } from '@/lib/labels';
import { deleteExam, saveExam, type ExamGradeLink } from '@/state/actions';
import { newExam, remindersFromOffsets } from '@/state/defaults';
import { useActiveCourse } from '@/state/selectors';
import { getData, useData } from '@/state/store';
import { confirmDialog, toast, type EditorProps } from '@/state/ui';
import type { Course, Exam, ID, ISODate, Subject } from '@/types';

/** Evaluación en la que cae la fecha (o la primera normal si no hay fechas). */
function guessPeriod(course: Course | undefined, subject: Subject | undefined, date: ISODate): ID {
  if (!course || !subject) return '';
  const usable = course.periods.filter((p) => (subject.grading.periods[p.id]?.categories.length ?? 0) > 0);
  const byDate = usable.find((p) => p.startDate && p.endDate && date >= p.startDate && date <= p.endDate);
  if (byDate) return byDate.id;
  // Sin fechas configuradas: la última evaluación normal que ya tiene notas, o la primera.
  const grades = getData().grades.filter((g) => g.subjectId === subject.id);
  const regular = usable.filter((p) => p.kind === 'regular');
  const withGrades = [...regular].reverse().find((p) => grades.some((g) => g.periodId === p.id));
  return (withGrades ?? regular[0] ?? usable[0])?.id ?? '';
}

function guessCategory(subject: Subject | undefined, periodId: ID): ID {
  const cats = subject?.grading.periods[periodId]?.categories ?? [];
  return (cats.find((c) => /ex[aá]m|parcial|global|prueba/i.test(c.name)) ?? cats[0])?.id ?? '';
}

interface Draft {
  exam: Exam;
  linkOn: boolean;
  periodId: ID;
  categoryId: ID;
}

function buildInitial(request: EditorProps<'exam'>['request']): Draft | null {
  const data = getData();
  const findSubject = (id: ID | null) => (id ? data.subjects.find((s) => s.id === id) : undefined);
  const courseOf = (s: Subject | undefined) => data.courses.find((c) => c.id === s?.courseId);
  if (request.id) {
    const found = data.exams.find((e) => e.id === request.id);
    if (!found) return null;
    const exam: Exam = { ...found, topicIds: [...found.topicIds], reminders: [...found.reminders] };
    const linked = data.grades.find((g) => g.examId === exam.id);
    const subject = findSubject(exam.subjectId);
    const periodId = linked?.periodId ?? guessPeriod(courseOf(subject), subject, exam.date);
    return { exam, linkOn: !!linked, periodId, categoryId: linked?.categoryId ?? guessCategory(subject, periodId) };
  }
  const rule = data.settings.notifications.exams;
  const exam = newExam({ reminders: rule.enabled ? remindersFromOffsets(rule.offsets) : [], ...request.defaults });
  const subject = findSubject(exam.subjectId);
  const periodId = guessPeriod(courseOf(subject), subject, exam.date);
  // Por defecto el examen aparece en Notas como nota pendiente (no cuenta como cero).
  return { exam, linkOn: true, periodId, categoryId: guessCategory(subject, periodId) };
}

export function ExamEditor({ request, onClose }: EditorProps<'exam'>) {
  const navigate = useNavigate();
  const [initial] = useState(() => buildInitial(request));
  const [draft, setDraft] = useState<Draft | null>(initial);
  const [showErrors, setShowErrors] = useState(false);
  const subjects = useData((s) => s.subjects);
  const courses = useData((s) => s.courses);
  const linked = useData((s) => (request.id ? s.grades.find((g) => g.examId === request.id) : undefined));
  const activeCourse = useActiveCourse();
  const editing = !!request.id;

  useEffect(() => {
    if (!initial) onClose();
  }, [initial, onClose]);

  const dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(initial), [draft, initial]);
  if (!draft || !initial) return null;

  const { exam } = draft;
  const subject = exam.subjectId ? subjects.find((s) => s.id === exam.subjectId) : undefined;
  const course = (subject ? courses.find((c) => c.id === subject.courseId) : undefined) ?? activeCourse ?? undefined;
  const scaleMax = course?.scaleMax ?? 10;
  const topics = subject?.topics ?? [];
  const selected = new Set(exam.topicIds);
  const periods = subject && course ? course.periods : [];
  const categories = subject?.grading.periods[draft.periodId]?.categories ?? [];
  const canLink = !!subject && !!draft.periodId && categories.some((c) => c.id === draft.categoryId);

  const setExam = (patch: Partial<Exam>) => setDraft((d) => (d ? { ...d, exam: { ...d.exam, ...patch } } : d));

  const changeSubject = (subjectId: ID | null) => {
    const next = subjectId ? subjects.find((s) => s.id === subjectId) : undefined;
    const nextCourse = next ? courses.find((c) => c.id === next.courseId) : undefined;
    const periodId = guessPeriod(nextCourse, next, exam.date);
    setDraft((d) =>
      d
        ? {
            ...d,
            // Los temas son de la asignatura anterior: dejan de valer.
            exam: { ...d.exam, subjectId, topicIds: [] },
            periodId,
            categoryId: guessCategory(next, periodId),
          }
        : d,
    );
  };

  const changePeriod = (periodId: ID) => setDraft((d) => (d ? { ...d, periodId, categoryId: guessCategory(subject, periodId) } : d));

  const toggleTopic = (id: ID, on: boolean) => {
    const next = new Set(selected);
    if (on) next.add(id);
    else next.delete(id);
    // Se guarda en el orden del temario.
    setExam({ topicIds: topics.filter((t) => next.has(t.id)).map((t) => t.id) });
  };

  const errors: { title?: string; date?: string; time?: string; duration?: string; target?: string } = {};
  if (!exam.title.trim() && !subject) errors.title = 'Escribe un título o elige una asignatura.';
  if (!isISODate(exam.date)) errors.date = 'Elige la fecha del examen.';
  if (exam.time !== null && !isHHMM(exam.time)) errors.time = 'La hora no es válida.';
  if (exam.durationMin !== null && (exam.durationMin < 5 || exam.durationMin > 600)) errors.duration = 'Entre 5 y 600 minutos.';
  if (exam.targetGrade !== null && (exam.targetGrade < 0 || exam.targetGrade > scaleMax)) {
    errors.target = `Debe estar entre 0 y ${fmtNum(scaleMax, 2, true)}.`;
  }
  const invalid = Object.keys(errors).length > 0;

  const save = (): boolean => {
    if (invalid) {
      setShowErrors(true);
      return false;
    }
    const title = exam.title.trim() || `Examen de ${subject?.name ?? ''}`.trim();
    let link: ExamGradeLink | null | undefined;
    if (draft.linkOn && canLink) link = { periodId: draft.periodId, categoryId: draft.categoryId };
    else if (linked) link = null;
    saveExam({ ...exam, title, location: exam.location.trim() }, link);
    toast(editing ? 'Examen actualizado' : 'Examen añadido', { type: 'success' });
    return true;
  };

  const remove = async () => {
    const extra = [
      'También se quitarán del plan sus sesiones de estudio pendientes.',
      linked ? (linked.score === null ? 'Su nota pendiente se eliminará de Notas.' : 'Su nota ya calificada se conserva en Notas.') : '',
    ]
      .filter(Boolean)
      .join(' ');
    const ok = await confirmDialog({
      title: '¿Eliminar este examen?',
      message: `«${initial.exam.title || 'Examen'}». ${extra}`,
      confirmLabel: 'Eliminar',
      danger: true,
    });
    if (!ok) return;
    deleteExam(initial.exam.id);
    toast('Examen eliminado');
    onClose();
  };

  const goTo = (path: string) => {
    // Si hay cambios se guardan antes de salir (si no son válidos, se avisa y no se sale).
    if (dirty && !save()) return;
    onClose();
    navigate(path);
  };

  const periodName = (id: ID | null) => course?.periods.find((p) => p.id === id)?.name ?? 'Evaluación';
  const linkedCategory = linked ? subject?.grading.periods[linked.periodId]?.categories.find((c) => c.id === linked.categoryId)?.name : undefined;

  return (
    <Modal
      open
      onClose={onClose}
      title={editing ? 'Editar examen' : 'Nuevo examen'}
      confirmClose={dirty}
      size="lg"
      footer={
        <>
          {editing && (
            <Button variant="danger" className="mr-auto" icon={<Trash2 className="size-4" />} onClick={() => void remove()}>
              Eliminar
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            variant="primary"
            onClick={() => {
              if (save()) onClose();
            }}
          >
            {editing ? 'Guardar' : 'Añadir'}
          </Button>
        </>
      }
    >
      <form
        className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (save()) onClose();
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Asignatura" htmlFor="exam-subject">
            <SubjectSelect id="exam-subject" value={exam.subjectId} onChange={changeSubject} />
          </Field>
          <Field label="Título" error={showErrors ? errors.title : null} htmlFor="exam-title">
            <Input
              id="exam-title"
              value={exam.title}
              onChange={(e) => setExam({ title: e.target.value })}
              placeholder={subject ? `Examen de ${subject.name}` : 'Parcial, global, temas 1 a 3…'}
              invalid={showErrors && !!errors.title}
              maxLength={140}
            />
          </Field>
        </div>

        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
          <Field label="Fecha" className="col-span-2 sm:col-span-1" error={showErrors ? errors.date : null}>
            <DateField value={exam.date} onChange={(d) => d && setExam({ date: d })} clearable={false} invalid={showErrors && !!errors.date} />
          </Field>
          <Field label="Hora" htmlFor="exam-time" error={showErrors ? errors.time : null}>
            <TimeField id="exam-time" value={exam.time} onChange={(time) => setExam({ time })} />
          </Field>
          <Field label="Duración" htmlFor="exam-duration" error={showErrors ? errors.duration : null}>
            <NumberInput
              id="exam-duration"
              value={exam.durationMin}
              onChange={(durationMin) => setExam({ durationMin })}
              decimals={0}
              min={5}
              max={600}
              suffix="min"
              placeholder="60"
            />
          </Field>
        </div>

        <Field label="Lugar" htmlFor="exam-location">
          <Input id="exam-location" value={exam.location} onChange={(e) => setExam({ location: e.target.value })} placeholder="Aula, laboratorio… (opcional)" maxLength={140} />
        </Field>

        {/* Temas que entran */}
        <section aria-labelledby="exam-topics-title">
          <div className="mb-1.5 flex items-center gap-2">
            <h3 id="exam-topics-title" className="flex-1 text-[13px] font-medium text-muted">
              Temas que entran
              {topics.length > 0 && (
                <span className="tabular ml-1.5 text-faint">
                  {selected.size === 0 ? 'todo el temario' : `${selected.size} de ${topics.length}`}
                </span>
              )}
            </h3>
            {topics.length > 0 && (
              <>
                <Button size="sm" variant="ghost" onClick={() => setExam({ topicIds: topics.map((t) => t.id) })}>
                  Todos
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setExam({ topicIds: [] })}>
                  Ninguno
                </Button>
              </>
            )}
          </div>
          {!subject && <p className="rounded-xl bg-surface-2 px-3 py-2.5 text-[13px] text-muted">Elige una asignatura para marcar los temas de su temario.</p>}
          {subject && topics.length === 0 && (
            <Banner
              tone="warn"
              title="Esta asignatura aún no tiene temario"
              action={
                <Button size="sm" variant="secondary" onClick={() => goTo(`/asignaturas/${subject.id}?tab=temario`)}>
                  Añadir temas
                  <ArrowRight className="size-3.5" />
                </Button>
              }
            >
              Sin temas, el planificador solo puede reservar un bloque genérico de estudio para este examen.
            </Banner>
          )}
          {topics.length > 0 && (
            <>
              <ul className="max-h-64 divide-y divide-line overflow-y-auto rounded-xl border border-line">
                {topics.map((topic, i) => {
                  const status = topicStatusInfo(topic.status);
                  return (
                    <li key={topic.id} className="flex min-h-11 items-center gap-2 px-3 py-1.5">
                      <div className="min-w-0 flex-1">
                        <Checkbox checked={selected.has(topic.id)} onChange={(on) => toggleTopic(topic.id, on)}>
                          <span className="line-clamp-2">
                            <span className="tabular text-faint">{i + 1}.</span> {topic.name || 'Tema sin nombre'}
                          </span>
                        </Checkbox>
                      </div>
                      <Badge color={status.color} className="hidden shrink-0 sm:inline-flex">
                        {status.label}
                      </Badge>
                      <span className="size-2 shrink-0 rounded-full sm:hidden" style={{ backgroundColor: status.color }} title={status.label} />
                    </li>
                  );
                })}
              </ul>
              <p className="mt-1.5 text-xs text-faint">
                {selected.size === 0
                  ? 'Si no marcas ninguno, el plan de estudio cuenta con todo el temario de la asignatura.'
                  : 'El plan de estudio reparte estos temas hasta la fecha del examen.'}
              </p>
            </>
          )}
        </section>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Nota objetivo"
            htmlFor="exam-target"
            error={showErrors ? errors.target : null}
            hint={
              subject?.targetGrade != null
                ? `Vacío: se usa el objetivo de la asignatura (${fmtNum(subject.targetGrade, 2, true)}).`
                : 'Opcional. Cuanto más alta, más repaso reserva el plan.'
            }
          >
            <NumberInput
              id="exam-target"
              value={exam.targetGrade}
              onChange={(targetGrade) => setExam({ targetGrade })}
              min={0}
              max={scaleMax}
              suffix={`/ ${fmtNum(scaleMax, 2, true)}`}
              placeholder={subject?.targetGrade != null ? fmtNum(subject.targetGrade, 2, true) : '—'}
            />
          </Field>
          <div className="flex items-center sm:pt-5">
            <div className="w-full">
              <Switch
                checked={exam.planEnabled}
                onChange={(planEnabled) => setExam({ planEnabled })}
                label="Incluir en el plan de estudio"
                description="El planificador reserva sesiones para prepararlo."
              />
            </div>
          </div>
        </div>

        <Field label="Recordatorios" hint={exam.time ? undefined : 'Sin hora, la antelación se cuenta desde la hora de referencia de los ajustes de notificaciones.'}>
          <ReminderEditor value={exam.reminders} onChange={(reminders) => setExam({ reminders })} />
        </Field>

        {/* Vínculo con Notas */}
        <section className="rounded-xl border border-line p-3.5" aria-label="Vínculo con Notas">
          <Switch
            checked={draft.linkOn}
            onChange={(linkOn) => setDraft((d) => (d ? { ...d, linkOn } : d))}
            label={
              <span className="inline-flex items-center gap-1.5">
                <GraduationCap className="size-4 text-muted" aria-hidden />
                {linked ? 'Vinculado a Notas' : 'Añadir a Notas como nota pendiente'}
              </span>
            }
            description="Aparece en Notas sin calificar (no cuenta como cero) y sigue la fecha y el nombre del examen."
          />
          {linked && (
            <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg bg-surface-2 px-3 py-2 text-[13px]">
              <span className="min-w-0 flex-1 truncate text-ink">
                {periodName(linked.periodId)}
                {linkedCategory ? ` · ${linkedCategory}` : ''}
              </span>
              {linked.score === null ? (
                <Badge tone="warn">Pendiente</Badge>
              ) : (
                <Badge tone="ok">
                  Nota: {fmtNum(linked.score, 2, true)} / {fmtNum(linked.maxScore, 2, true)}
                </Badge>
              )}
              {draft.linkOn && (
                <Button size="sm" variant="ghost" icon={<Unlink className="size-3.5" />} onClick={() => setDraft((d) => (d ? { ...d, linkOn: false } : d))}>
                  Desvincular
                </Button>
              )}
            </div>
          )}
          {linked && !draft.linkOn && (
            <p className="mt-2 text-xs text-warn">
              {linked.score === null
                ? 'Al guardar, la nota pendiente se eliminará de Notas.'
                : 'Al guardar, la nota se conserva en Notas pero dejará de seguir a este examen.'}
            </p>
          )}
          {draft.linkOn && !subject && <p className="mt-2 text-xs text-muted">Elige una asignatura para poder añadirlo a sus notas.</p>}
          {draft.linkOn && subject && (
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <Field label="Evaluación" htmlFor="exam-period">
                <Select id="exam-period" value={draft.periodId} onChange={(e) => changePeriod(e.target.value)}>
                  {!draft.periodId && <option value="">Elige una evaluación</option>}
                  {periods.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Categoría" htmlFor="exam-category">
                <Select
                  id="exam-category"
                  value={draft.categoryId}
                  disabled={categories.length === 0}
                  onChange={(e) => setDraft((d) => (d ? { ...d, categoryId: e.target.value } : d))}
                >
                  {categories.length === 0 && <option value="">Sin categorías</option>}
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name || 'Sin nombre'} ({fmtNum(c.weight, 2, true)} %)
                    </option>
                  ))}
                </Select>
              </Field>
              {categories.length === 0 && (
                <p className="text-xs text-warn sm:col-span-2">
                  Esta evaluación no tiene categorías de nota, así que el examen no se añadirá a Notas.{' '}
                  <button type="button" className="font-medium underline" onClick={() => goTo(`/notas/${subject.id}`)}>
                    Configurar los criterios
                  </button>
                </p>
              )}
            </div>
          )}
        </section>

        <Field label="Notas" htmlFor="exam-notes">
          <Textarea id="exam-notes" value={exam.notes} onChange={(e) => setExam({ notes: e.target.value })} placeholder="Material permitido, tipo de preguntas… (opcional)" />
        </Field>
        <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
      </form>
    </Modal>
  );
}
