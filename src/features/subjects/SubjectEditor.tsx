import { useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Archive, ArchiveRestore, Trash2 } from 'lucide-react';
import {
  Button,
  ColorPicker,
  Field,
  IconPicker,
  Input,
  Modal,
  NumberInput,
  Select,
  SubjectAvatar,
  Textarea,
  cx,
} from '@/components/ui';
import { fmtNum } from '@/lib/format';
import { DIFFICULTY_LABELS } from '@/lib/labels';
import { deleteSubject, saveSubject } from '@/state/actions';
import { defaultGrading, newSubject } from '@/state/defaults';
import { getData, useData } from '@/state/store';
import { confirmDialog, toast, type EditorProps } from '@/state/ui';
import type { Subject } from '@/types';
import { unusedColor } from './shared';

/** Campos que gestiona este formulario (el resto de la asignatura no se toca al guardar). */
type Draft = Pick<
  Subject,
  'name' | 'color' | 'icon' | 'teacher' | 'difficulty' | 'targetGrade' | 'credits' | 'defaultTopicMin' | 'notes' | 'courseId'
>;

const pick = (s: Subject): Draft => ({
  name: s.name,
  color: s.color,
  icon: s.icon,
  teacher: s.teacher,
  difficulty: s.difficulty,
  targetGrade: s.targetGrade,
  credits: s.credits,
  defaultTopicMin: s.defaultTopicMin,
  notes: s.notes,
  courseId: s.courseId,
});

export function SubjectEditor({ request, onClose }: EditorProps<'subject'>) {
  const navigate = useNavigate();
  const location = useLocation();
  const courses = useData((s) => s.courses);

  // La base se calcula una sola vez al abrir el editor.
  const [base] = useState<Subject | null>(() => {
    const data = getData();
    if (request.id) return data.subjects.find((s) => s.id === request.id) ?? null;
    const course =
      data.courses.find((c) => c.id === (request.defaults?.courseId ?? data.settings.activeCourseId)) ?? data.courses[0] ?? null;
    return newSubject(course, { color: unusedColor(course?.id), ...request.defaults, courseId: course?.id ?? '' });
  });
  const isNew = !request.id;
  const [draft, setDraft] = useState<Draft | null>(() => (base ? pick(base) : null));
  const [submitted, setSubmitted] = useState(false);

  const course = useMemo(() => courses.find((c) => c.id === draft?.courseId) ?? null, [courses, draft?.courseId]);
  const sortedCourses = useMemo(() => [...courses].sort((a, b) => b.startDate.localeCompare(a.startDate)), [courses]);

  if (!base || !draft) {
    return (
      <Modal open onClose={onClose} title="Asignatura" size="sm" footer={<Button onClick={onClose}>Cerrar</Button>}>
        <p className="text-sm text-muted">Esta asignatura ya no existe. Puede que se haya eliminado en otro dispositivo.</p>
      </Modal>
    );
  }

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => (d ? { ...d, [key]: value } : d));
  const dirty = JSON.stringify(draft) !== JSON.stringify(pick(base));
  const scaleMax = course?.scaleMax ?? 10;

  const errors = {
    name: draft.name.trim() === '' ? 'Escribe el nombre de la asignatura.' : null,
    course: !course ? 'Elige el curso al que pertenece.' : null,
    targetGrade:
      draft.targetGrade !== null && (draft.targetGrade < 0 || draft.targetGrade > scaleMax)
        ? `El objetivo debe estar entre 0 y ${fmtNum(scaleMax, 2, true)}.`
        : null,
    credits: draft.credits !== null && (draft.credits <= 0 || draft.credits > 120) ? 'Los créditos deben estar entre 0,5 y 120.' : null,
    defaultTopicMin:
      !Number.isFinite(draft.defaultTopicMin) || draft.defaultTopicMin < 10 || draft.defaultTopicMin > 600
        ? 'Indica un tiempo entre 10 y 600 minutos.'
        : null,
  };
  const hasErrors = Object.values(errors).some(Boolean);
  const show = (key: keyof typeof errors) => (submitted ? errors[key] : null);

  const save = () => {
    setSubmitted(true);
    if (hasErrors || !course) return;
    const fields: Draft = { ...draft, name: draft.name.trim(), teacher: draft.teacher.trim(), notes: draft.notes.trim() };
    if (isNew) {
      // Si se ha cambiado de curso, los criterios de evaluación son los de ese curso.
      const grading = base.courseId === course.id ? base.grading : defaultGrading(course);
      const subject: Subject = { ...base, ...fields, grading, order: Date.now() };
      saveSubject(subject);
      toast(`«${subject.name}» creada. Añade ahora su temario.`, { type: 'success' });
      onClose();
      navigate(`/asignaturas/${subject.id}?tab=temario`);
      return;
    }
    // Se aplica sobre la versión más reciente para no pisar temario, horario ni criterios.
    const latest = getData().subjects.find((s) => s.id === base.id) ?? base;
    saveSubject({ ...latest, ...fields, courseId: latest.courseId });
    toast('Cambios guardados', { type: 'success' });
    onClose();
  };

  const toggleArchive = () => {
    const latest = getData().subjects.find((s) => s.id === base.id);
    if (!latest) return;
    saveSubject({ ...latest, archived: !latest.archived });
    toast(latest.archived ? `«${latest.name}» vuelve a estar activa` : `«${latest.name}» archivada`, { type: 'success' });
    onClose();
  };

  const remove = async () => {
    const data = getData();
    const grades = data.grades.filter((g) => g.subjectId === base.id).length;
    const exams = data.exams.filter((e) => e.subjectId === base.id).length;
    const ok = await confirmDialog({
      title: `¿Eliminar «${base.name || 'esta asignatura'}»?`,
      message:
        `Se borrarán su temario, su horario, ${grades === 1 ? '1 nota' : `${grades} notas`}, ` +
        `${exams === 1 ? '1 examen' : `${exams} exámenes`} y las sesiones de estudio pendientes.\n\n` +
        'Las tareas y los eventos se conservan, pero quedarán sin asignatura. Esta acción no se puede deshacer.\n\n' +
        'Si solo quieres dejar de verla, archívala.',
      confirmLabel: 'Eliminar',
      danger: true,
    });
    if (!ok) return;
    deleteSubject(base.id);
    toast('Asignatura eliminada', { type: 'success' });
    onClose();
    if (location.pathname.startsWith(`/asignaturas/${base.id}`) || location.pathname.startsWith(`/notas/${base.id}`)) {
      navigate('/asignaturas', { replace: true });
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={isNew ? 'Nueva asignatura' : 'Editar asignatura'}
      subtitle={course ? course.name : undefined}
      size="lg"
      confirmClose={dirty}
      footer={
        <>
          {!isNew && (
            <div className="mr-auto flex gap-1.5">
              <Button variant="danger" icon={<Trash2 className="size-4" />} onClick={() => void remove()} aria-label="Eliminar asignatura">
                <span className="hidden sm:inline">Eliminar</span>
              </Button>
              <Button
                variant="ghost"
                icon={base.archived ? <ArchiveRestore className="size-4" /> : <Archive className="size-4" />}
                onClick={toggleArchive}
              >
                {base.archived ? 'Restaurar' : 'Archivar'}
              </Button>
            </div>
          )}
          {/* Al editar en móvil no cabe: se cierra con la X o deslizando. */}
          <span className={cx(!isNew && 'hidden sm:block')}>
            <Button variant="ghost" onClick={onClose}>
              Cancelar
            </Button>
          </span>
          <Button variant="primary" onClick={save}>
            {isNew ? 'Crear asignatura' : 'Guardar'}
          </Button>
        </>
      }
    >
      <form
        className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
        noValidate
      >
        <div className="flex items-end gap-3">
          <SubjectAvatar color={draft.color} icon={draft.icon} size={44} />
          <Field label="Nombre" error={show('name')} className="flex-1" htmlFor="subject-name">
            <Input
              id="subject-name"
              value={draft.name}
              onChange={(e) => set('name', e.target.value)}
              placeholder="Matemáticas II, Historia, Química…"
              maxLength={80}
              autoFocus={isNew}
              invalid={!!show('name')}
              autoComplete="off"
            />
          </Field>
        </div>

        {isNew && sortedCourses.length > 1 && (
          <Field label="Curso" error={show('course')} htmlFor="subject-course">
            <Select id="subject-course" value={draft.courseId} onChange={(e) => set('courseId', e.target.value)}>
              {sortedCourses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
        )}

        <Field label="Color">
          <ColorPicker value={draft.color} onChange={(c) => set('color', c)} />
        </Field>

        <Field label="Icono">
          <IconPicker value={draft.icon} onChange={(i) => set('icon', i)} color={draft.color} />
        </Field>

        <Field label="Profesor/a" htmlFor="subject-teacher">
          <Input
            id="subject-teacher"
            value={draft.teacher}
            onChange={(e) => set('teacher', e.target.value)}
            placeholder="Opcional"
            maxLength={80}
            autoComplete="off"
          />
        </Field>

        <Field
          label={`Dificultad · ${DIFFICULTY_LABELS[draft.difficulty - 1] ?? ''}`}
          hint="El planificador reserva más tiempo de repaso y da prioridad a las asignaturas difíciles."
        >
          <div className="grid grid-cols-5 gap-1.5" role="radiogroup" aria-label="Dificultad">
            {DIFFICULTY_LABELS.map((label, i) => {
              const value = i + 1;
              const active = draft.difficulty === value;
              return (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  aria-label={label}
                  title={label}
                  onClick={() => set('difficulty', value)}
                  className={cx(
                    'flex h-11 flex-col items-center justify-center rounded-xl border text-sm font-semibold transition',
                    active ? 'border-transparent text-white' : 'border-line bg-surface text-muted hover:bg-surface-2 hover:text-ink',
                  )}
                  style={active ? { backgroundColor: draft.color } : undefined}
                >
                  {value}
                </button>
              );
            })}
          </div>
        </Field>

        <div className="grid gap-4 sm:grid-cols-3">
          <Field
            label="Objetivo de nota"
            error={show('targetGrade')}
            hint={`Opcional. Escala del curso: 0 a ${fmtNum(scaleMax, 2, true)}.`}
            htmlFor="subject-target"
          >
            <NumberInput
              id="subject-target"
              value={draft.targetGrade}
              onChange={(n) => set('targetGrade', n)}
              min={0}
              max={scaleMax}
              decimals={2}
              placeholder="Sin objetivo"
              invalid={!!show('targetGrade')}
            />
          </Field>
          <Field
            label="Créditos"
            error={show('credits')}
            hint="Opcional. En la universidad ponderan la media global."
            htmlFor="subject-credits"
          >
            <NumberInput
              id="subject-credits"
              value={draft.credits}
              onChange={(n) => set('credits', n)}
              min={0.5}
              max={120}
              decimals={1}
              placeholder="—"
              invalid={!!show('credits')}
            />
          </Field>
          <Field
            label="Tiempo por tema"
            error={show('defaultTopicMin')}
            hint="Lo que sueles tardar en estudiar un tema."
            htmlFor="subject-topicmin"
          >
            <NumberInput
              id="subject-topicmin"
              value={Number.isFinite(draft.defaultTopicMin) ? draft.defaultTopicMin : null}
              onChange={(n) => set('defaultTopicMin', n ?? Number.NaN)}
              min={10}
              max={600}
              decimals={0}
              suffix="min"
              invalid={!!show('defaultTopicMin')}
            />
          </Field>
        </div>

        <Field label="Notas" htmlFor="subject-notes">
          <Textarea
            id="subject-notes"
            value={draft.notes}
            onChange={(e) => set('notes', e.target.value)}
            placeholder="Libro de texto, tutorías, criterios del profesor…"
            rows={3}
            maxLength={2000}
          />
        </Field>

        {/* Permite guardar con Intro desde cualquier campo de texto. */}
        <button type="submit" className="hidden" tabIndex={-1} aria-hidden />
      </form>
    </Modal>
  );
}
