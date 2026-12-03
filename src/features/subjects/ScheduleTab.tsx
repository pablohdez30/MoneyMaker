import { useMemo, useState } from 'react';
import { CalendarDays, Clock, MapPin, Pencil, Plus, Trash2 } from 'lucide-react';
import { Banner, Button, Card, EmptyState, Field, IconButton, Input, Modal, Select, TimeField, cx } from '@/components/ui';
import { WEEKDAY_ABBR, WEEKDAY_NAMES, capitalize, fmtDuration, isHHMM, isoWeekday, timeToMin, todayISO } from '@/lib/dates';
import { uid } from '@/lib/format';
import { saveSubject } from '@/state/actions';
import { getData, useData } from '@/state/store';
import { confirmDialog, toast } from '@/state/ui';
import type { HHMM, ID, ScheduleSlot, Subject } from '@/types';

const bySlot = (a: ScheduleSlot, b: ScheduleSlot) => a.weekday - b.weekday || a.start.localeCompare(b.start);

function updateSchedule(subjectId: ID, change: (slots: ScheduleSlot[]) => ScheduleSlot[]): void {
  const current = getData().subjects.find((s) => s.id === subjectId);
  if (!current) return;
  saveSubject({ ...current, schedule: change(current.schedule) });
}

interface SlotDraft {
  /** Franja que se edita; null al añadir. */
  id: ID | null;
  weekdays: number[];
  start: HHMM | null;
  end: HHMM | null;
  room: string;
}

export function ScheduleTab({ subject }: { subject: Subject }) {
  const subjects = useData((s) => s.subjects);
  const [draft, setDraft] = useState<SlotDraft | null>(null);
  const slots = useMemo(() => [...subject.schedule].sort(bySlot), [subject.schedule]);
  const today = isoWeekday(todayISO());
  const weekMin = slots.reduce((t, s) => t + Math.max(0, timeToMin(s.end) - timeToMin(s.start)), 0);
  const days = slots.some((s) => s.weekday > 5) ? [1, 2, 3, 4, 5, 6, 7] : [1, 2, 3, 4, 5];

  // Clases de las demás asignaturas del curso, para avisar de coincidencias.
  const others = useMemo(
    () =>
      subjects
        .filter((s) => s.id !== subject.id && s.courseId === subject.courseId && !s.archived)
        .flatMap((s) => s.schedule.map((slot) => ({ slot, name: s.name }))),
    [subjects, subject.id, subject.courseId],
  );

  const openNew = () => {
    const last = slots[slots.length - 1];
    setDraft({ id: null, weekdays: [], start: last?.start ?? '08:30', end: last?.end ?? '09:25', room: last?.room ?? '' });
  };
  const openEdit = (slot: ScheduleSlot) =>
    setDraft({ id: slot.id, weekdays: [slot.weekday], start: slot.start, end: slot.end, room: slot.room });

  const remove = async (slot: ScheduleSlot) => {
    const ok = await confirmDialog({
      title: '¿Eliminar esta clase?',
      message: `${capitalize(WEEKDAY_NAMES[slot.weekday - 1])}, de ${slot.start} a ${slot.end}. Dejará de aparecer en el calendario.`,
      confirmLabel: 'Eliminar',
      danger: true,
    });
    if (!ok) return;
    updateSchedule(subject.id, (list) => list.filter((s) => s.id !== slot.id));
    toast('Clase eliminada', { type: 'success' });
  };

  return (
    <div className="space-y-4">
      <Banner tone="info">
        Las clases aparecen cada semana en el calendario durante el curso, y el planificador no coloca sesiones de estudio encima.
      </Banner>

      {slots.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-line-strong bg-surface">
          <EmptyState
            icon={<CalendarDays />}
            title="Sin horario"
            description="Añade las horas de clase de esta asignatura. Puedes marcar varios días a la vez si la hora es la misma."
            action={
              <Button variant="primary" icon={<Plus className="size-4" />} onClick={openNew}>
                Añadir clase
              </Button>
            }
          />
        </div>
      ) : (
        <>
          {/* Vista semanal compacta */}
          <Card padded={false} className="overflow-hidden">
            <div className="flex items-center justify-between gap-3 px-4 pt-4 sm:px-5">
              <p className="flex items-center gap-1.5 text-xs text-muted">
                <Clock className="size-3.5" aria-hidden />
                {slots.length === 1 ? '1 clase' : `${slots.length} clases`} · {fmtDuration(weekMin)} a la semana
              </p>
              <Button size="sm" variant="soft" icon={<Plus className="size-3.5" />} onClick={openNew} className="h-10 sm:h-8">
                Añadir clase
              </Button>
            </div>
            <div className={cx('grid gap-1.5 p-3 sm:gap-2 sm:p-5', days.length === 7 ? 'grid-cols-7' : 'grid-cols-5')}>
              {days.map((wd) => {
                const daySlots = slots.filter((s) => s.weekday === wd);
                return (
                  <div key={wd} className="min-w-0">
                    <p
                      className={cx(
                        'mb-1.5 rounded-md py-1 text-center text-[11px] font-semibold uppercase tracking-wide',
                        wd === today ? 'bg-accent/10 text-accent' : 'text-faint',
                      )}
                    >
                      {WEEKDAY_ABBR[wd - 1]}
                    </p>
                    <div className="space-y-1.5">
                      {daySlots.length === 0 && <div className="h-10 rounded-lg border border-dashed border-line" aria-hidden />}
                      {daySlots.map((slot) => (
                        <button
                          key={slot.id}
                          type="button"
                          onClick={() => openEdit(slot)}
                          title={`${capitalize(WEEKDAY_NAMES[wd - 1])} ${slot.start}–${slot.end}${slot.room ? ` · ${slot.room}` : ''}. Editar`}
                          className="tabular block w-full rounded-lg px-1 py-1.5 text-center text-[11px] font-semibold leading-tight transition hover:brightness-95 sm:text-xs"
                          style={{ backgroundColor: `color-mix(in srgb, ${subject.color} 15%, transparent)`, color: subject.color }}
                        >
                          {slot.start}
                          <span className="block font-normal opacity-80">{slot.end}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>

          {/* Lista editable */}
          <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
            {slots.map((slot) => {
              const clash = others.find((o) => overlaps(o.slot, slot));
              return (
                <li key={slot.id} className="flex items-center gap-2 py-1.5 pl-4 pr-1.5 sm:pr-2.5">
                  <button type="button" onClick={() => openEdit(slot)} className="min-w-0 flex-1 py-1.5 text-left">
                    <span className="block text-sm font-medium text-ink">
                      {capitalize(WEEKDAY_NAMES[slot.weekday - 1])}
                      <span className="tabular ml-2 font-normal text-muted">
                        {slot.start} – {slot.end}
                      </span>
                    </span>
                    <span className="mt-0.5 flex flex-wrap items-center gap-x-3 text-xs text-muted">
                      <span>{fmtDuration(timeToMin(slot.end) - timeToMin(slot.start))}</span>
                      {slot.room && (
                        <span className="inline-flex min-w-0 items-center gap-1">
                          <MapPin className="size-3 shrink-0" aria-hidden />
                          <span className="truncate">{slot.room}</span>
                        </span>
                      )}
                      {clash && <span className="text-warn">Coincide con {clash.name}</span>}
                    </span>
                  </button>
                  <IconButton label="Editar clase" onClick={() => openEdit(slot)}>
                    <Pencil className="size-4" />
                  </IconButton>
                  <IconButton label="Eliminar clase" onClick={() => void remove(slot)}>
                    <Trash2 className="size-4" />
                  </IconButton>
                </li>
              );
            })}
          </ul>
        </>
      )}

      {draft && <SlotModal subject={subject} draft={draft} others={others} onClose={() => setDraft(null)} />}
    </div>
  );
}

function overlaps(a: Pick<ScheduleSlot, 'weekday' | 'start' | 'end'>, b: Pick<ScheduleSlot, 'weekday' | 'start' | 'end'>): boolean {
  return a.weekday === b.weekday && timeToMin(a.start) < timeToMin(b.end) && timeToMin(b.start) < timeToMin(a.end);
}

/* ───────────── Alta y edición de una clase ───────────── */

function SlotModal({
  subject,
  draft: initial,
  others,
  onClose,
}: {
  subject: Subject;
  draft: SlotDraft;
  others: { slot: ScheduleSlot; name: string }[];
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(initial);
  const [submitted, setSubmitted] = useState(false);
  const editing = draft.id !== null;
  const rest = subject.schedule.filter((s) => s.id !== draft.id);

  const timesOk = isHHMM(draft.start) && isHHMM(draft.end);
  const orderOk = timesOk && timeToMin(draft.end as HHMM) > timeToMin(draft.start as HHMM);
  const duplicated = orderOk
    ? draft.weekdays.filter((wd) => rest.some((s) => s.weekday === wd && s.start === draft.start && s.end === draft.end))
    : [];
  const errors = {
    weekdays: draft.weekdays.length === 0 ? 'Elige al menos un día.' : null,
    time: !timesOk ? 'Indica la hora de inicio y la de fin.' : !orderOk ? 'La hora de fin debe ser posterior a la de inicio.' : null,
    duplicate:
      duplicated.length > 0
        ? `Ya hay una clase con ese mismo horario el ${duplicated.map((wd) => WEEKDAY_NAMES[wd - 1]).join(', ')}.`
        : null,
  };
  const hasErrors = Object.values(errors).some(Boolean);

  // Avisos que no impiden guardar: solapamientos con esta u otras asignaturas.
  const warnings: string[] = [];
  if (orderOk) {
    for (const wd of draft.weekdays) {
      const probe = { weekday: wd, start: draft.start as HHMM, end: draft.end as HHMM };
      const own = rest.find((s) => overlaps(s, probe) && !(s.start === probe.start && s.end === probe.end));
      if (own) warnings.push(`El ${WEEKDAY_NAMES[wd - 1]} se solapa con otra clase de esta asignatura (${own.start}–${own.end}).`);
      const other = others.find((o) => overlaps(o.slot, probe));
      if (other) warnings.push(`El ${WEEKDAY_NAMES[wd - 1]} coincide con ${other.name} (${other.slot.start}–${other.slot.end}).`);
    }
  }

  const toggleDay = (wd: number) =>
    setDraft((d) => ({
      ...d,
      weekdays: editing ? [wd] : d.weekdays.includes(wd) ? d.weekdays.filter((x) => x !== wd) : [...d.weekdays, wd].sort((a, b) => a - b),
    }));

  const save = () => {
    setSubmitted(true);
    if (hasErrors) return;
    const start = draft.start as HHMM;
    const end = draft.end as HHMM;
    const room = draft.room.trim();
    updateSchedule(subject.id, (list) => {
      if (draft.id) return list.map((s) => (s.id === draft.id ? { ...s, weekday: draft.weekdays[0], start, end, room } : s));
      return [...list, ...draft.weekdays.map((weekday) => ({ id: uid(), weekday, start, end, room }))];
    });
    toast(editing ? 'Clase actualizada' : draft.weekdays.length === 1 ? 'Clase añadida' : `${draft.weekdays.length} clases añadidas`, {
      type: 'success',
    });
    onClose();
  };

  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);

  return (
    <Modal
      open
      onClose={onClose}
      title={editing ? 'Editar clase' : 'Añadir clase'}
      subtitle={subject.name}
      confirmClose={dirty}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" onClick={save}>
            {editing ? 'Guardar' : 'Añadir'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {editing ? (
          <Field label="Día" htmlFor="slot-day">
            <Select id="slot-day" value={draft.weekdays[0]} onChange={(e) => toggleDay(Number(e.target.value))}>
              {WEEKDAY_NAMES.map((name, i) => (
                <option key={i} value={i + 1}>
                  {capitalize(name)}
                </option>
              ))}
            </Select>
          </Field>
        ) : (
          <Field
            label="Días"
            error={submitted ? errors.weekdays : null}
            hint="Marca varios si la clase es a la misma hora."
          >
            <div className="grid grid-cols-7 gap-1.5" role="group" aria-label="Días de la semana">
              {WEEKDAY_ABBR.map((name, i) => {
                const wd = i + 1;
                const on = draft.weekdays.includes(wd);
                return (
                  <button
                    key={wd}
                    type="button"
                    aria-pressed={on}
                    aria-label={capitalize(WEEKDAY_NAMES[i])}
                    onClick={() => toggleDay(wd)}
                    className={cx(
                      'h-11 rounded-xl border text-xs font-semibold capitalize transition',
                      on ? 'border-transparent text-white' : 'border-line bg-surface text-muted hover:bg-surface-2 hover:text-ink',
                    )}
                    style={on ? { backgroundColor: subject.color } : undefined}
                  >
                    {name}
                  </button>
                );
              })}
            </div>
          </Field>
        )}

        <div className="grid grid-cols-2 gap-3">
          <Field label="Empieza" htmlFor="slot-start">
            <TimeField id="slot-start" value={draft.start} onChange={(start) => setDraft((d) => ({ ...d, start }))} />
          </Field>
          <Field label="Termina" htmlFor="slot-end">
            <TimeField id="slot-end" value={draft.end} onChange={(end) => setDraft((d) => ({ ...d, end }))} />
          </Field>
        </div>
        {(submitted || timesOk) && (errors.time || errors.duplicate) && (
          <p role="alert" className="-mt-2 text-xs text-danger">
            {errors.time ?? errors.duplicate}
          </p>
        )}

        <Field label="Aula" htmlFor="slot-room">
          <Input
            id="slot-room"
            value={draft.room}
            onChange={(e) => setDraft((d) => ({ ...d, room: e.target.value }))}
            placeholder="Opcional"
            maxLength={60}
            autoComplete="off"
          />
        </Field>

        {warnings.length > 0 && (
          <Banner tone="warn" title="Revisa el horario">
            <ul className="list-inside list-disc">
              {[...new Set(warnings)].map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          </Banner>
        )}
      </div>
    </Modal>
  );
}
