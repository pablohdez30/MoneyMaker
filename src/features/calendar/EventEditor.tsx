/** Editor de eventos del calendario (clases sueltas, actividades personales, citas…). */
import { useEffect, useMemo, useState } from 'react';
import { Repeat, Trash2 } from 'lucide-react';
import {
  Banner,
  Button,
  ColorPicker,
  DateField,
  Field,
  Input,
  Modal,
  RecurrenceEditor,
  ReminderEditor,
  Segmented,
  SubjectSelect,
  Switch,
  Textarea,
  TimeField,
} from '@/components/ui';
import { entryTypeInfo } from '@/lib/calendar';
import { capitalize, fmtDate, isHHMM, isISODate, minToTime, timeToMin } from '@/lib/dates';
import { describeRecurrence } from '@/lib/recurrence';
import { deleteEvent, deleteEventOccurrence, saveEvent } from '@/state/actions';
import { newEvent, remindersFromOffsets } from '@/state/defaults';
import { getData, useData } from '@/state/store';
import { confirmDialog, toast, type EditorProps } from '@/state/ui';
import type { CalEvent, EventType, HHMM } from '@/types';

const TYPES: { value: EventType; label: string }[] = [
  { value: 'event', label: 'Evento' },
  { value: 'class', label: 'Clase' },
  { value: 'personal', label: 'Personal' },
  { value: 'other', label: 'Otro' },
];

function nextFullHour(): HHMM {
  const h = Math.min(22, new Date().getHours() + 1);
  return minToTime(h * 60);
}

function buildInitial(request: EditorProps<'event'>['request']): CalEvent | null {
  const data = getData();
  if (request.id) {
    const found = data.events.find((e) => e.id === request.id);
    return found ? { ...found, exceptions: [...found.exceptions], reminders: [...found.reminders] } : null;
  }
  const rule = data.settings.notifications.events;
  return newEvent({
    reminders: rule.enabled ? remindersFromOffsets(rule.offsets) : [],
    ...request.defaults,
  });
}

export function EventEditor({ request, onClose }: EditorProps<'event'>) {
  const [initial] = useState(() => buildInitial(request));
  const [draft, setDraft] = useState<CalEvent | null>(initial);
  const [showErrors, setShowErrors] = useState(false);
  const [askDelete, setAskDelete] = useState(false);
  const subjects = useData((s) => s.subjects);
  const editing = !!request.id;

  // El evento ya no existe (p. ej. se borró en otro dispositivo).
  useEffect(() => {
    if (!initial) onClose();
  }, [initial, onClose]);

  const dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(initial), [draft, initial]);
  if (!draft || !initial) return null;

  const set = (patch: Partial<CalEvent>) => setDraft((d) => (d ? { ...d, ...patch } : d));

  const errors: { title?: string; date?: string; time?: string; recurrence?: string } = {};
  if (!draft.title.trim()) errors.title = 'Escribe un título.';
  if (!isISODate(draft.date)) errors.date = 'Elige una fecha.';
  if (!draft.allDay) {
    if (!isHHMM(draft.startTime)) errors.time = 'Indica la hora de inicio.';
    else if (draft.endTime && (!isHHMM(draft.endTime) || timeToMin(draft.endTime) <= timeToMin(draft.startTime))) {
      errors.time = 'La hora de fin debe ser posterior a la de inicio.';
    }
  }
  if (draft.recurrence?.until && draft.recurrence.until < draft.date) {
    errors.recurrence = 'La repetición termina antes de la fecha del evento.';
  }
  const invalid = Object.keys(errors).length > 0;

  const subject = draft.subjectId ? subjects.find((s) => s.id === draft.subjectId) : undefined;
  const autoColor = subject?.color ?? entryTypeInfo(draft.type).color;
  const occurrence = request.occurrenceDate ?? null;
  const isSeries = editing && !!initial.recurrence;

  const save = () => {
    if (invalid) {
      setShowErrors(true);
      return;
    }
    const start = draft.allDay ? null : draft.startTime;
    const end = draft.allDay || !start ? null : (draft.endTime ?? minToTime(Math.min(24 * 60 - 1, timeToMin(start) + 60)));
    saveEvent({ ...draft, title: draft.title.trim(), startTime: start, endTime: end, location: draft.location.trim() });
    toast(editing ? 'Evento actualizado' : 'Evento añadido al calendario', { type: 'success' });
    onClose();
  };

  const removeAll = () => {
    deleteEvent(initial.id);
    toast(isSeries ? 'Serie eliminada' : 'Evento eliminado', { action: { label: 'Deshacer', onClick: () => saveEvent(initial) } });
    onClose();
  };

  const removeOccurrence = () => {
    if (!occurrence) return;
    deleteEventOccurrence(initial.id, occurrence);
    toast(`Eliminada la repetición del ${fmtDate(occurrence, "d 'de' MMMM")}`, {
      action: { label: 'Deshacer', onClick: () => saveEvent(initial) },
    });
    onClose();
  };

  const remove = async () => {
    if (isSeries) {
      setAskDelete(true);
      return;
    }
    const ok = await confirmDialog({
      title: '¿Eliminar este evento?',
      message: `«${initial.title || 'Sin título'}» desaparecerá del calendario.`,
      confirmLabel: 'Eliminar',
      danger: true,
    });
    if (ok) removeAll();
  };

  const setAllDay = (allDay: boolean) => {
    if (allDay) set({ allDay: true });
    else {
      const start = draft.startTime ?? nextFullHour();
      set({ allDay: false, startTime: start, endTime: draft.endTime ?? minToTime(Math.min(24 * 60 - 1, timeToMin(start) + 60)) });
    }
  };

  const setStart = (start: HHMM | null) => {
    // Al cambiar el inicio se conserva la duración.
    if (start && draft.startTime && draft.endTime && isHHMM(draft.startTime) && isHHMM(draft.endTime)) {
      const duration = timeToMin(draft.endTime) - timeToMin(draft.startTime);
      if (duration > 0) {
        set({ startTime: start, endTime: minToTime(Math.min(24 * 60 - 1, timeToMin(start) + duration)) });
        return;
      }
    }
    set({ startTime: start });
  };

  return (
    <>
      <Modal
        open
        onClose={onClose}
        title={editing ? 'Editar evento' : 'Nuevo evento'}
        subtitle={isSeries && occurrence ? `Repetición del ${fmtDate(occurrence, "EEEE d 'de' MMMM")}` : undefined}
        confirmClose={dirty}
        size="md"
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
            <Button variant="primary" onClick={save}>
              {editing ? 'Guardar' : 'Añadir'}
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
          {isSeries && (
            <Banner tone="info" title="Este evento se repite">
              {describeRecurrence(initial.recurrence, initial.date)}. Los cambios que hagas aquí se aplican a toda la serie. Para cambiar solo un
              día, arrástralo en el calendario a otra fecha u hora.
            </Banner>
          )}

          <Field label="Título" error={showErrors ? errors.title : null} htmlFor="event-title">
            <Input
              id="event-title"
              value={draft.title}
              onChange={(e) => set({ title: e.target.value })}
              placeholder="Entrenamiento, tutoría, cumpleaños…"
              autoFocus={!editing}
              invalid={showErrors && !!errors.title}
              maxLength={140}
            />
          </Field>

          <Field label="Tipo">
            <Segmented ariaLabel="Tipo de evento" block value={draft.type} onChange={(type) => set({ type })} options={TYPES} />
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={draft.recurrence ? 'Fecha de inicio' : 'Fecha'} error={showErrors ? errors.date : null}>
              <DateField value={draft.date} onChange={(d) => d && set({ date: d })} clearable={false} invalid={showErrors && !!errors.date} />
            </Field>
            <Field label="Asignatura" htmlFor="event-subject">
              <SubjectSelect id="event-subject" value={draft.subjectId} onChange={(subjectId) => set({ subjectId })} />
            </Field>
          </div>

          <Switch checked={draft.allDay} onChange={setAllDay} label="Todo el día" />

          {!draft.allDay && (
            <Field error={showErrors ? errors.time : null}>
              <div className="grid grid-cols-2 gap-4">
                <Field label="Empieza" htmlFor="event-start">
                  <TimeField id="event-start" value={draft.startTime} onChange={setStart} />
                </Field>
                <Field label="Termina" htmlFor="event-end">
                  <TimeField id="event-end" value={draft.endTime} onChange={(endTime) => set({ endTime })} />
                </Field>
              </div>
            </Field>
          )}

          <Field label="Lugar" htmlFor="event-location">
            <Input id="event-location" value={draft.location} onChange={(e) => set({ location: e.target.value })} placeholder="Opcional" maxLength={140} />
          </Field>

          <Field
            label={
              <span className="inline-flex items-center gap-1.5">
                <Repeat className="size-3.5" aria-hidden /> Repetición
              </span>
            }
            error={showErrors ? errors.recurrence : null}
          >
            <RecurrenceEditor value={draft.recurrence} onChange={(recurrence) => set({ recurrence })} startDate={draft.date} />
          </Field>

          <Field
            label="Recordatorios"
            hint={draft.allDay ? 'En eventos de todo el día, la antelación se cuenta desde la hora de referencia de los ajustes de notificaciones.' : undefined}
          >
            <ReminderEditor value={draft.reminders} onChange={(reminders) => set({ reminders })} />
          </Field>

          <div className="space-y-3">
            <Switch
              checked={draft.color !== null}
              onChange={(on) => set({ color: on ? autoColor : null })}
              label="Color propio"
              description={`Si no, se usa el de ${subject ? 'la asignatura' : 'su tipo'}.`}
            />
            {draft.color !== null && <ColorPicker value={draft.color} onChange={(color) => set({ color })} />}
          </div>

          <Field label="Notas" htmlFor="event-notes">
            <Textarea id="event-notes" value={draft.notes} onChange={(e) => set({ notes: e.target.value })} placeholder="Opcional" />
          </Field>
          {/* Permite guardar con Intro desde cualquier campo de texto. */}
          <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
        </form>
      </Modal>

      <Modal open={askDelete} onClose={() => setAskDelete(false)} title="Eliminar evento repetido" size="sm">
        <p className="text-sm text-muted">
          «{initial.title || 'Sin título'}» se repite. ¿Qué quieres eliminar?
        </p>
        <div className="mt-4 space-y-2">
          {occurrence && (
            <Button block variant="secondary" onClick={removeOccurrence}>
              Solo el {capitalize(fmtDate(occurrence, "EEEE d 'de' MMMM"))}
            </Button>
          )}
          <Button block variant="danger" onClick={removeAll}>
            Toda la serie
          </Button>
          <Button block variant="ghost" onClick={() => setAskDelete(false)}>
            Cancelar
          </Button>
        </div>
      </Modal>
    </>
  );
}
