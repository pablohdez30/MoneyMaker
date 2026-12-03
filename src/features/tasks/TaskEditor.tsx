import { useEffect, useMemo, useRef, useState } from 'react';
import { Copy, Trash2 } from 'lucide-react';
import {
  Banner,
  Button,
  DateField,
  Field,
  IconButton,
  Input,
  Modal,
  NumberInput,
  RecurrenceEditor,
  ReminderEditor,
  Segmented,
  SubjectSelect,
  Textarea,
  TimeField,
  cx,
} from '@/components/ui';
import { filePut } from '@/db/db';
import { fmtDuration } from '@/lib/dates';
import { PRIORITIES, TASK_KINDS, TASK_STATUSES } from '@/lib/labels';
import { duplicateTask, saveTask, setTaskStatus } from '@/state/actions';
import { newTask, remindersFromOffsets } from '@/state/defaults';
import { getData, useData } from '@/state/store';
import { confirmDialog, openEditor, toast, type EditorProps } from '@/state/ui';
import type { ID, ISODate, Priority, Subtask, Task, TaskKind, TaskStatus } from '@/types';
import { AttachmentsEditor, LinksEditor, Section, SubtasksEditor, linkLabel, normalizeUrl, refProp } from './editorParts';
import { purgeOrphanFiles, removeTaskWithUndo } from './taskUtils';

const DURATION_PRESETS = [15, 30, 60, 90, 120];
const MAX_DURATION = 6000;

interface Errors {
  title?: string;
  start?: string;
  duration?: string;
  recurrence?: string;
  links: Set<ID>;
}

function validate(t: Task): Errors {
  const e: Errors = { links: new Set() };
  if (!t.title.trim()) e.title = 'Escribe un nombre para la tarea.';
  if (t.startDate && t.dueDate && t.startDate > t.dueDate) e.start = 'La fecha de inicio no puede ser posterior a la fecha límite.';
  if (t.durationMin !== null && (!(t.durationMin > 0) || t.durationMin > MAX_DURATION)) {
    e.duration = t.durationMin > MAX_DURATION ? 'La duración máxima es de 100 horas (6000 min).' : 'La duración debe ser mayor que cero.';
  }
  if (t.recurrence) {
    if (!t.dueDate) e.recurrence = 'Una tarea que se repite necesita fecha límite.';
    else if (t.recurrence.until && t.recurrence.until < t.dueDate) e.recurrence = 'La repetición no puede terminar antes de la fecha límite.';
  }
  for (const l of t.links) if (!normalizeUrl(l.url)) e.links.add(l.id);
  return e;
}

const hasErrors = (e: Errors) => !!(e.title || e.start || e.duration || e.recurrence || e.links.size);

/** Estado que corresponde al progreso de las subtareas tras marcar o desmarcar una. */
function statusAfterToggle(prev: TaskStatus, subtasks: Subtask[]): TaskStatus {
  if (subtasks.length === 0) return prev;
  const done = subtasks.filter((s) => s.done).length;
  if (done === subtasks.length) return 'done';
  if (done > 0) return 'in_progress';
  return prev === 'done' ? 'pending' : prev;
}

export function TaskEditor({ request, onClose }: EditorProps<'task'>) {
  const existing = useData((s) => (request.id ? s.tasks.find((t) => t.id === request.id) : undefined));
  const isNew = !request.id;

  const [initial] = useState<Task | null>(() => {
    if (request.id) return existing ? structuredClone(existing) : null;
    const d = request.defaults ?? {};
    const offsets = getData().settings.notifications.tasks.offsets;
    return newTask({ ...d, reminders: d.reminders ?? (d.dueDate ? remindersFromOffsets(offsets) : []) });
  });
  const [draft, setDraft] = useState<Task | null>(initial);
  const [showErrors, setShowErrors] = useState(false);
  const [saving, setSaving] = useState(false);
  const pending = useRef(new Map<ID, File>()).current;
  const remindersTouched = useRef(false);
  const titleRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);

  // En una tarea nueva el cursor empieza en el nombre (tras el foco inicial del propio modal).
  useEffect(() => {
    if (isNew) titleRef.current?.focus();
  }, [isNew]);

  const initialJson = useMemo(() => JSON.stringify(initial), [initial]);
  const dirty = !!draft && (JSON.stringify(draft) !== initialJson || pending.size > 0);

  if (!draft) {
    return (
      <Modal open onClose={onClose} title="Tarea no encontrada" size="sm" footer={<Button onClick={onClose}>Cerrar</Button>}>
        <p className="text-sm text-muted">Esta tarea ya no existe. Puede que la hayas eliminado en otro dispositivo.</p>
      </Modal>
    );
  }

  const errors = validate(draft);
  const shown: Errors = showErrors ? errors : { links: new Set() };
  const patch = (p: Partial<Task>) => setDraft((prev) => (prev ? { ...prev, ...p } : prev));

  const setDueDate = (dueDate: ISODate | null) => {
    const p: Partial<Task> = { dueDate };
    if (!dueDate) {
      p.dueTime = null;
      if (isNew && !remindersTouched.current) p.reminders = [];
    } else if (isNew && !remindersTouched.current && !draft.dueDate && draft.reminders.length === 0) {
      // Recordatorios por defecto de los ajustes, la primera vez que se pone fecha.
      p.reminders = remindersFromOffsets(getData().settings.notifications.tasks.offsets);
    }
    patch(p);
  };

  const setSubtasks = (subtasks: Subtask[], toggled?: boolean) => {
    patch(toggled ? { subtasks, status: statusAfterToggle(draft.status, subtasks) } : { subtasks });
  };

  const setStatus = (status: TaskStatus) => {
    // Completar la tarea marca todas sus subtareas, igual que en la lista.
    patch(status === 'done' ? { status, subtasks: draft.subtasks.map((s) => ({ ...s, done: true })) } : { status });
  };

  /** Guarda la tarea. Devuelve su id, o null si no se ha podido guardar. */
  const persist = async (): Promise<ID | null> => {
    if (saving) return null;
    if (hasErrors(errors)) {
      setShowErrors(true);
      requestAnimationFrame(() => bodyRef.current?.querySelector('[role="alert"]')?.scrollIntoView({ block: 'center', behavior: 'smooth' }));
      return null;
    }
    setSaving(true);
    try {
      for (const a of draft.attachments) {
        const file = pending.get(a.id);
        if (file) await filePut({ id: a.id, name: a.name, mime: a.mime, blob: file });
      }
    } catch (err) {
      console.error('[tareas] No se pudo guardar un adjunto', err);
      setSaving(false);
      toast('No se han podido guardar los archivos adjuntos. Comprueba el espacio libre del dispositivo.', { type: 'error', duration: 6000 });
      return null;
    }
    pending.clear();

    const clean: Task = {
      ...draft,
      title: draft.title.trim(),
      description: draft.description.trim(),
      dueTime: draft.dueDate ? draft.dueTime : null,
      durationMin: draft.durationMin === null ? null : Math.round(draft.durationMin),
      subtasks: draft.subtasks.map((s) => ({ ...s, title: s.title.trim() })).filter((s) => s.title !== ''),
      links: draft.links.map((l) => {
        const url = normalizeUrl(l.url) as string;
        return { ...l, url, label: l.label.trim() || linkLabel({ label: '', url }) };
      }),
    };

    const wasDone = !isNew && initial?.status === 'done';
    if (clean.status === 'done' && !wasDone && clean.recurrence && clean.dueDate) {
      // Al completar una tarea repetida, la acción compartida guarda el historial y la pasa a su siguiente fecha.
      saveTask({ ...clean, status: !isNew && initial?.status === 'in_progress' ? 'in_progress' : 'pending' });
      setTaskStatus(clean.id, 'done');
    } else {
      saveTask(clean);
    }

    // Los adjuntos quitados se borran del dispositivo si ya no los usa ninguna tarea.
    const kept = new Set(clean.attachments.map((a) => a.id));
    purgeOrphanFiles((initial?.attachments ?? []).map((a) => a.id).filter((id) => !kept.has(id)));
    setSaving(false);
    return clean.id;
  };

  const requestClose = async () => {
    if (dirty) {
      const ok = await confirmDialog({
        title: '¿Descartar los cambios?',
        message: 'Hay cambios sin guardar.',
        confirmLabel: 'Descartar',
        cancelLabel: 'Seguir editando',
        danger: true,
      });
      if (!ok) return;
    }
    onClose();
  };

  const save = async () => {
    const id = await persist();
    if (!id) return;
    toast(isNew ? 'Tarea creada' : 'Cambios guardados', { type: 'success' });
    onClose();
  };

  const duplicate = async () => {
    const id = dirty ? await persist() : draft.id;
    if (!id) return;
    const copy = duplicateTask(id);
    if (!copy) return;
    toast('Tarea duplicada: estás editando la copia', { type: 'success' });
    openEditor({ kind: 'task', id: copy.id });
  };

  const remove = async () => {
    const ok = await confirmDialog({
      title: '¿Eliminar esta tarea?',
      message: `«${draft.title.trim() || 'Sin título'}» se eliminará con sus subtareas${draft.attachments.length ? ' y archivos adjuntos' : ''}.`,
      confirmLabel: 'Eliminar',
      danger: true,
    });
    if (!ok) return;
    onClose();
    const current = getData().tasks.find((t) => t.id === draft.id);
    if (current) removeTaskWithUndo(current);
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={isNew ? 'Nueva tarea' : 'Editar tarea'}
      size="lg"
      confirmClose={dirty}
      headerActions={
        !isNew && (
          <>
            <IconButton label="Duplicar tarea" size="sm" onClick={() => void duplicate()}>
              <Copy className="size-4" />
            </IconButton>
            <IconButton label="Eliminar tarea" size="sm" className="text-danger hover:bg-danger/10 hover:text-danger" onClick={() => void remove()}>
              <Trash2 className="size-4" />
            </IconButton>
          </>
        )
      }
      footer={
        <>
          <Button variant="ghost" onClick={() => void requestClose()}>
            Cancelar
          </Button>
          <Button variant="primary" onClick={() => void save()} disabled={saving}>
            {isNew ? 'Crear tarea' : 'Guardar'}
          </Button>
        </>
      }
    >
      <div
        ref={bodyRef}
        className="space-y-4"
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            void save();
          }
        }}
      >
        {showErrors && hasErrors(errors) && (
          <Banner tone="danger" title="Revisa los campos marcados">
            Hay datos que corregir antes de guardar.
          </Banner>
        )}

        <Field error={shown.title}>
          <Input
            {...refProp(titleRef)}
            value={draft.title}
            onChange={(e) => patch({ title: e.target.value })}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
              e.preventDefault();
              // En pantallas táctiles Intro solo cierra el teclado, para poder seguir rellenando la tarea.
              if (window.matchMedia?.('(pointer: coarse)').matches) e.currentTarget.blur();
              else void save();
            }}
            placeholder="¿Qué tienes que hacer?"
            aria-label="Nombre de la tarea"
            maxLength={200}
            invalid={!!shown.title}
            className="h-11 text-base font-medium"
            enterKeyHint="done"
          />
        </Field>

        <Textarea
          value={draft.description}
          onChange={(e) => patch({ description: e.target.value })}
          placeholder="Descripción, instrucciones, páginas del libro…"
          aria-label="Descripción"
          rows={2}
          maxLength={4000}
        />

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Asignatura" htmlFor="task-subject">
            <SubjectSelect id="task-subject" value={draft.subjectId} onChange={(subjectId) => patch({ subjectId })} />
          </Field>
          <Field label="Tipo">
            <Segmented<TaskKind> block ariaLabel="Tipo" value={draft.kind} onChange={(kind) => patch({ kind })} options={TASK_KINDS.map((k) => ({ value: k.id, label: k.label }))} />
          </Field>

        </div>

        <div className="grid grid-cols-2 gap-x-3 gap-y-4 sm:gap-x-4">
          <Field label="Fecha de inicio" htmlFor="task-start" error={shown.start}>
            <DateField id="task-start" value={draft.startDate} onChange={(startDate) => patch({ startDate })} invalid={!!shown.start} max={draft.dueDate} />
          </Field>
          <Field label="Fecha límite" htmlFor="task-due">
            <DateField id="task-due" value={draft.dueDate} onChange={setDueDate} />
          </Field>

          <Field label="Hora" htmlFor="task-time" hint={draft.dueDate ? 'Opcional' : 'Pon antes una fecha límite'}>
            <TimeField id="task-time" value={draft.dueDate ? draft.dueTime : null} onChange={(dueTime) => patch({ dueTime })} disabled={!draft.dueDate} />
          </Field>
          <Field label="Duración estimada" htmlFor="task-duration" error={shown.duration}>
            <NumberInput
              id="task-duration"
              value={draft.durationMin}
              onChange={(durationMin) => patch({ durationMin })}
              min={1}
              max={MAX_DURATION}
              decimals={0}
              suffix="min"
              placeholder="Sin estimar"
              invalid={!!shown.duration}
            />
            <div className="mt-1.5 flex flex-wrap gap-1">
              {DURATION_PRESETS.map((m) => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={draft.durationMin === m}
                  onClick={() => patch({ durationMin: draft.durationMin === m ? null : m })}
                  className={cx(
                    'h-8 shrink-0 whitespace-nowrap rounded-lg px-2 text-xs font-medium transition',
                    draft.durationMin === m ? 'bg-accent/10 text-accent' : 'bg-surface-2 text-muted hover:text-ink',
                  )}
                >
                  {fmtDuration(m)}
                </button>
              ))}
            </div>
          </Field>

        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Prioridad">
            <Segmented<Priority>
              block
              ariaLabel="Prioridad"
              value={draft.priority}
              onChange={(priority) => patch({ priority })}
              options={[...PRIORITIES].reverse().map((p) => ({
                value: p.id,
                label: p.label,
                icon: <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: p.color }} aria-hidden />,
              }))}
            />
          </Field>
          <Field label="Estado">
            <Segmented<TaskStatus> block ariaLabel="Estado" value={draft.status} onChange={setStatus} options={TASK_STATUSES.map((s) => ({ value: s.id, label: s.label }))} />
          </Field>
        </div>

        <SubtasksEditor value={draft.subtasks} onChange={setSubtasks} />

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Section
            title="Recordatorios"
            hint={
              draft.dueDate
                ? draft.dueTime
                  ? undefined
                  : `Sin hora, los avisos se calculan respecto a las ${getData().settings.notifications.allDayTime} del día límite.`
                : 'Los avisos «… antes» necesitan fecha límite. También puedes elegir una fecha y hora concretas.'
            }
          >
            <ReminderEditor
              value={draft.reminders}
              onChange={(reminders) => {
                remindersTouched.current = true;
                patch({ reminders });
              }}
            />
          </Section>
          <Section title="Repetición" hint={draft.recurrence ? 'Al completarla, la tarea pasa sola a su siguiente fecha.' : undefined}>
            {draft.dueDate || draft.recurrence ? (
              <RecurrenceEditor value={draft.recurrence} onChange={(recurrence) => patch({ recurrence })} startDate={draft.dueDate} />
            ) : (
              <p className="flex min-h-10 items-center rounded-xl border border-dashed border-line px-3 text-sm text-faint">Pon una fecha límite para repetir la tarea.</p>
            )}
            {shown.recurrence && (
              <p role="alert" className="mt-1 text-xs text-danger">
                {shown.recurrence}
              </p>
            )}
          </Section>
        </div>

        <LinksEditor value={draft.links} onChange={(links) => patch({ links })} errors={shown.links} />
        <AttachmentsEditor value={draft.attachments} onChange={(attachments) => patch({ attachments })} pending={pending} />
      </div>
    </Modal>
  );
}
