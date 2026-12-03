import { useMemo, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { Banner, Button, DateField, Field, Input, Modal, NumberInput, Segmented, Select, SubjectSelect, Switch, Textarea, TimeField } from '@/components/ui';
import { busyIntervals } from '@/lib/calendar';
import { capitalize, fmtDuration, fmtShort, isHHMM, minToTime, timeToMin, todayISO } from '@/lib/dates';
import { SESSION_KINDS, sessionKindLabel } from '@/lib/labels';
import { deleteSession, saveSession, setSessionStatus } from '@/state/actions';
import { newSession } from '@/state/defaults';
import { getData, useData } from '@/state/store';
import { confirmDialog, toast, type EditorProps } from '@/state/ui';
import type { SessionKind, SessionStatus, StudySession } from '@/types';
import { DurationSelect } from './parts';

function autoTitle(s: StudySession): string {
  const data = getData();
  const subject = data.subjects.find((x) => x.id === s.subjectId);
  const topic = subject?.topics.find((t) => t.id === s.topicId);
  const task = data.tasks.find((t) => t.id === s.taskId);
  const exam = data.exams.find((e) => e.id === s.examId);
  if (s.kind === 'task' && task) return task.title || 'Tarea';
  if (topic) {
    if (s.kind === 'review') return `Repasar: ${topic.name}`;
    if (s.kind === 'practice') return `Ejercicios: ${topic.name}`;
    return `Estudiar: ${topic.name}`;
  }
  const about = exam?.title || subject?.name;
  return about ? `${sessionKindLabel(s.kind)} · ${about}` : sessionKindLabel(s.kind);
}

export function SessionEditor({ request, onClose }: EditorProps<'session'>) {
  const existing = useData((s) => (request.id ? s.sessions.find((x) => x.id === request.id) : undefined));
  const [initial] = useState<StudySession>(() => existing ?? newSession({ auto: false, locked: true, ...request.defaults }));
  const [form, setForm] = useState<StudySession>(initial);
  const [submitted, setSubmitted] = useState(false);
  const isNew = !existing;

  const subjects = useData((s) => s.subjects);
  const exams = useData((s) => s.exams);
  const tasks = useData((s) => s.tasks);
  const sessions = useData((s) => s.sessions);
  const data = useData();
  const today = todayISO();

  const set = (patch: Partial<StudySession>) => setForm((f) => ({ ...f, ...patch }));
  const dirty = JSON.stringify(form) !== JSON.stringify(initial);

  const subject = subjects.find((s) => s.id === form.subjectId);
  const examOptions = useMemo(
    () =>
      exams
        .filter((e) => e.id === form.examId || ((!form.subjectId || e.subjectId === form.subjectId) && e.date >= today))
        .sort((a, b) => a.date.localeCompare(b.date)),
    [exams, form.subjectId, form.examId, today],
  );
  const taskOptions = useMemo(
    () =>
      tasks
        .filter((t) => t.id === form.taskId || (t.status !== 'done' && (!form.subjectId || !t.subjectId || t.subjectId === form.subjectId)))
        .sort((a, b) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999')),
    [tasks, form.subjectId, form.taskId],
  );

  /* Validación */
  const errors: Partial<Record<'date' | 'duration' | 'time' | 'doneMin', string>> = {};
  if (!form.date) errors.date = 'Elige una fecha.';
  if (!Number.isFinite(form.durationMin) || form.durationMin < 5) errors.duration = 'La duración mínima es de 5 minutos.';
  else if (form.durationMin > 720) errors.duration = 'La duración máxima es de 12 horas.';
  if (form.startTime !== null && !isHHMM(form.startTime)) errors.time = 'Hora no válida.';
  else if (form.startTime && timeToMin(form.startTime) + form.durationMin > 24 * 60) errors.time = 'La sesión terminaría después de medianoche.';
  if (form.status !== 'planned' && (form.doneMin < 0 || form.doneMin > 720)) errors.doneMin = 'Indica los minutos hechos (entre 0 y 720).';
  if (form.status === 'done' && form.doneMin < 1) errors.doneMin = 'Indica cuántos minutos estudiaste.';
  const invalid = Object.keys(errors).length > 0;

  /* Solapes (solo aviso) */
  const overlap = useMemo(() => {
    if (!form.startTime || !isHHMM(form.startTime) || !form.date || form.status !== 'planned') return null;
    const start = timeToMin(form.startTime);
    const end = start + form.durationMin;
    const busy = busyIntervals(data, form.date).find((b) => b.start < end && b.end > start);
    if (busy) return `Coincide con una clase, un examen o un evento (${minToTime(busy.start)} – ${minToTime(busy.end)}).`;
    const other = sessions.find(
      (s) =>
        s.id !== form.id &&
        s.date === form.date &&
        s.status === 'planned' &&
        s.startTime &&
        timeToMin(s.startTime) < end &&
        timeToMin(s.startTime) + s.durationMin > start,
    );
    return other ? `Coincide con otra sesión: «${other.title || 'Sesión de estudio'}» (${other.startTime}).` : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.startTime, form.durationMin, form.date, form.status, form.id, sessions, data.events, data.exams, data.subjects]);

  const moved =
    !!existing &&
    existing.auto &&
    !existing.locked &&
    (form.date !== existing.date || form.startTime !== existing.startTime || form.durationMin !== existing.durationMin);

  const save = () => {
    setSubmitted(true);
    if (invalid) return;
    const durationMin = Math.round(form.durationMin);
    const base: StudySession = {
      ...form,
      title: form.title.trim(),
      notes: form.notes.trim(),
      durationMin,
      // Una sesión automática que el usuario mueve a mano queda fijada para que el plan no la deshaga.
      locked: form.auto ? form.locked || moved : true,
      // El estado se aplica después con setSessionStatus (que también registra el tiempo real).
      status: existing?.status ?? 'planned',
      doneMin: existing?.doneMin ?? 0,
    };
    if (!base.title) base.title = autoTitle(base);
    saveSession(base);

    const statusChanged = form.status !== base.status;
    const doneChanged = form.status !== 'planned' && Math.round(form.doneMin) !== base.doneMin;
    if (statusChanged || doneChanged) {
      setSessionStatus(base.id, form.status, form.status === 'planned' ? undefined : Math.round(form.doneMin));
    }
    toast(isNew ? 'Sesión añadida al plan.' : moved ? 'Sesión guardada y fijada: el plan no la moverá.' : 'Sesión guardada.', { type: 'success' });
    onClose();
  };

  const remove = async () => {
    if (!existing) return;
    const ok = await confirmDialog({
      title: '¿Eliminar esta sesión?',
      message: existing.status === 'done' ? 'También se borrará el tiempo de estudio que registró.' : undefined,
      confirmLabel: 'Eliminar',
      danger: true,
    });
    if (!ok) return;
    deleteSession(existing.id);
    toast('Sesión eliminada.');
    onClose();
  };

  const setStatus = (status: SessionStatus) => {
    if (status === 'done') set({ status, doneMin: form.doneMin > 0 ? form.doneMin : Math.round(form.durationMin) || 0 });
    else if (status === 'planned') set({ status, doneMin: 0 });
    else set({ status, doneMin: existing?.status === 'done' ? 0 : form.doneMin });
  };

  return (
    <Modal
      open
      onClose={onClose}
      confirmClose={dirty}
      size="lg"
      title={isNew ? 'Nueva sesión de estudio' : 'Editar sesión'}
      subtitle={existing?.auto ? 'Creada por el planificador automático' : undefined}
      footer={
        <>
          {!isNew && (
            <Button variant="danger" icon={<Trash2 className="size-4" />} className="mr-auto" onClick={() => void remove()}>
              Eliminar
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" onClick={save}>
            {isNew ? 'Añadir sesión' : 'Guardar'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Título" htmlFor="session-title" hint="Si lo dejas vacío se pone solo a partir del tipo y el tema.">
          <Input
            id="session-title"
            value={form.title}
            onChange={(e) => set({ title: e.target.value })}
            placeholder={autoTitle(form)}
            maxLength={140}
            autoFocus={isNew}
          />
        </Field>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Tipo" htmlFor="session-kind">
            <Select id="session-kind" value={form.kind} onChange={(e) => set({ kind: e.target.value as SessionKind })}>
              {SESSION_KINDS.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Asignatura" htmlFor="session-subject">
            <SubjectSelect
              id="session-subject"
              value={form.subjectId}
              onChange={(subjectId) => {
                const keepExam = form.examId && exams.find((e) => e.id === form.examId)?.subjectId === subjectId;
                set({ subjectId, topicId: null, examId: keepExam ? form.examId : null });
              }}
            />
          </Field>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Fecha" htmlFor="session-date" error={submitted ? errors.date : null}>
            <DateField id="session-date" value={form.date || null} onChange={(date) => set({ date: date ?? '' })} clearable={false} invalid={submitted && !!errors.date} />
          </Field>
          <Field label="Hora de inicio" htmlFor="session-time" hint={errors.time ? undefined : 'Opcional'} error={errors.time ?? null}>
            <TimeField id="session-time" value={form.startTime} onChange={(startTime) => set({ startTime })} />
          </Field>
          <Field label="Duración" htmlFor="session-duration" error={errors.duration ?? null}>
            <DurationSelect id="session-duration" value={form.durationMin} min={5} max={480} step={5} onChange={(durationMin) => set({ durationMin })} />
          </Field>
        </div>

        {overlap && <Banner tone="warn">{overlap}</Banner>}

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Tema" htmlFor="session-topic">
            <Select
              id="session-topic"
              value={form.topicId ?? ''}
              disabled={!subject || subject.topics.length === 0}
              onChange={(e) => set({ topicId: e.target.value || null })}
            >
              <option value="">{!subject ? 'Elige antes una asignatura' : subject.topics.length === 0 ? 'La asignatura no tiene temario' : 'Sin tema concreto'}</option>
              {subject?.topics.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name || 'Tema sin nombre'}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Examen que prepara" htmlFor="session-exam">
            <Select
              id="session-exam"
              value={form.examId ?? ''}
              onChange={(e) => {
                const exam = exams.find((x) => x.id === e.target.value);
                set({ examId: exam?.id ?? null, subjectId: exam?.subjectId ?? form.subjectId });
              }}
            >
              <option value="">Ninguno</option>
              {examOptions.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.title || 'Examen'} · {capitalize(fmtShort(e.date))}
                </option>
              ))}
            </Select>
          </Field>
        </div>

        {(form.kind === 'task' || form.taskId) && (
          <Field label="Tarea en la que trabajas" htmlFor="session-task">
            <Select id="session-task" value={form.taskId ?? ''} onChange={(e) => set({ taskId: e.target.value || null })}>
              <option value="">Ninguna</option>
              {taskOptions.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title || 'Tarea'}
                  {t.dueDate ? ` · ${capitalize(fmtShort(t.dueDate))}` : ''}
                </option>
              ))}
            </Select>
          </Field>
        )}

        <Field label="Notas" htmlFor="session-notes">
          <Textarea id="session-notes" rows={2} value={form.notes} onChange={(e) => set({ notes: e.target.value })} placeholder="Qué quieres conseguir, páginas, ejercicios…" />
        </Field>

        {form.auto ? (
          <div className="rounded-xl bg-surface-2 p-3.5">
            <Switch
              checked={form.locked || moved}
              disabled={moved}
              onChange={(locked) => set({ locked })}
              label="Fijar esta sesión"
              description={
                moved
                  ? 'Al cambiarle el día, la hora o la duración queda fijada: el planificador ya no la moverá.'
                  : 'El planificador no la moverá ni la borrará al reorganizar.'
              }
            />
          </div>
        ) : (
          <p className="rounded-xl bg-surface-2 px-3.5 py-3 text-[13px] text-muted">
            Las sesiones añadidas a mano se respetan siempre: el planificador organiza el resto del estudio a su alrededor.
          </p>
        )}

        {!isNew && (
          <div className="space-y-3 border-t border-line pt-4">
            <Field label="Estado">
              <Segmented<SessionStatus>
                ariaLabel="Estado de la sesión"
                block
                value={form.status}
                onChange={setStatus}
                options={[
                  { value: 'planned', label: 'Pendiente' },
                  { value: 'done', label: 'Hecha' },
                  { value: 'skipped', label: 'No terminada' },
                ]}
              />
            </Field>
            {form.status !== 'planned' && (
              <Field
                label="Minutos que estudiaste"
                htmlFor="session-done"
                error={submitted ? errors.doneMin : null}
                hint={
                  form.status === 'skipped'
                    ? `Lo que hiciste se conserva; el resto (hasta ${fmtDuration(form.durationMin)}) se reparte al reorganizar.`
                    : 'Se guarda como tiempo real de estudio en tus estadísticas.'
                }
              >
                <NumberInput
                  id="session-done"
                  className="w-32"
                  value={form.doneMin}
                  min={0}
                  max={720}
                  decimals={0}
                  suffix="min"
                  onChange={(n) => set({ doneMin: n ?? 0 })}
                />
              </Field>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
