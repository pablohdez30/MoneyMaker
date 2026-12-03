import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { Button, DateField, Field, Modal, NumberInput, Select, SubjectSelect, TimeField } from '@/components/ui';
import { dateTimeToMs, fmtDate, fmtDuration, isHHMM, todayISO } from '@/lib/dates';
import { addLog, deleteLog } from '@/state/actions';
import { newLog } from '@/state/defaults';
import { useData } from '@/state/store';
import { confirmDialog, toast, type EditorProps } from '@/state/ui';
import type { StudyLog } from '@/types';

/**
 * Tiempo de estudio añadido a mano. Si `defaults.id` corresponde a un registro
 * existente, se edita ese registro en lugar de crear uno nuevo.
 */
export function LogEditor({ request, onClose }: EditorProps<'log'>) {
  const existingId = request.defaults?.id;
  const existing = useData((s) => (existingId ? s.logs.find((l) => l.id === existingId) : undefined));
  const [initial] = useState<StudyLog>(() => existing ?? newLog({ source: 'manual', minutes: 30, ...request.defaults }));
  const [form, setForm] = useState<StudyLog>(initial);
  const [time, setTime] = useState<string | null>(() => (existing ? fmtDate(new Date(existing.startedAt), 'HH:mm') : null));
  const [minutes, setMinutes] = useState<number | null>(initial.minutes || null);
  const [submitted, setSubmitted] = useState(false);
  const isNew = !existing;
  const today = todayISO();

  const subject = useData((s) => s.subjects.find((x) => x.id === form.subjectId));
  const set = (patch: Partial<StudyLog>) => setForm((f) => ({ ...f, ...patch }));
  const dirty = JSON.stringify(form) !== JSON.stringify(initial) || minutes !== (initial.minutes || null);

  const errors: Partial<Record<'date' | 'minutes', string>> = {};
  if (!form.date) errors.date = 'Elige una fecha.';
  else if (form.date > today) errors.date = 'No puedes registrar tiempo de un día futuro.';
  if (minutes === null || minutes < 1) errors.minutes = 'Indica al menos 1 minuto.';
  else if (minutes > 960) errors.minutes = 'Como máximo 16 horas (960 min) por registro.';
  const invalid = Object.keys(errors).length > 0;

  const save = () => {
    setSubmitted(true);
    if (invalid || minutes === null) return;
    const mins = Math.round(minutes);
    // Sin hora: se conserva la original si no ha cambiado el día; si no, mediodía.
    const startedAt = isHHMM(time)
      ? dateTimeToMs(form.date, time)
      : existing && existing.date === form.date
        ? existing.startedAt
        : form.date === today
          ? Math.max(dateTimeToMs(form.date, '00:00'), Date.now() - mins * 60_000)
          : dateTimeToMs(form.date, '12:00');
    addLog({ ...form, minutes: mins, startedAt });
    toast(isNew ? `Añadidos ${fmtDuration(mins)} de estudio.` : 'Registro actualizado.', { type: 'success' });
    onClose();
  };

  const remove = async () => {
    if (!existing) return;
    const ok = await confirmDialog({ title: '¿Eliminar este registro?', message: 'Dejará de contar en tus estadísticas.', confirmLabel: 'Eliminar', danger: true });
    if (!ok) return;
    deleteLog(existing.id);
    toast('Registro eliminado.');
    onClose();
  };

  return (
    <Modal
      open
      onClose={onClose}
      confirmClose={dirty}
      title={isNew ? 'Añadir tiempo de estudio' : 'Editar tiempo de estudio'}
      subtitle="Para lo que estudiaste sin el temporizador"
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
            {isNew ? 'Añadir' : 'Guardar'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Asignatura" htmlFor="log-subject">
          <SubjectSelect
            id="log-subject"
            value={form.subjectId}
            noneLabel="Estudio libre (sin asignatura)"
            onChange={(subjectId) => set({ subjectId, topicId: null })}
          />
        </Field>
        {subject && subject.topics.length > 0 && (
          <Field label="Tema" htmlFor="log-topic">
            <Select id="log-topic" value={form.topicId ?? ''} onChange={(e) => set({ topicId: e.target.value || null })}>
              <option value="">Sin tema concreto</option>
              {subject.topics.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name || 'Tema sin nombre'}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Fecha" htmlFor="log-date" error={submitted || form.date > today ? errors.date : null}>
            <DateField id="log-date" value={form.date || null} onChange={(date) => set({ date: date ?? '' })} max={today} clearable={false} invalid={!!errors.date && (submitted || form.date > today)} />
          </Field>
          <Field label="Hora de inicio" htmlFor="log-time" hint="Opcional">
            <TimeField id="log-time" value={time} onChange={setTime} />
          </Field>
        </div>
        <Field label="Tiempo estudiado" htmlFor="log-minutes" error={submitted ? errors.minutes : null}>
          <div className="flex flex-wrap items-center gap-2">
            <NumberInput
              id="log-minutes"
              className="w-32"
              value={minutes}
              onChange={setMinutes}
              min={1}
              max={960}
              decimals={0}
              suffix="min"
              invalid={submitted && !!errors.minutes}
              autoFocus={isNew}
            />
            {[25, 45, 60, 90].map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMinutes(m)}
                className={`h-10 rounded-xl px-3 text-[13px] font-medium transition ${
                  minutes === m ? 'bg-accent/10 text-accent' : 'bg-surface-2 text-muted hover:text-ink'
                }`}
              >
                {fmtDuration(m)}
              </button>
            ))}
          </div>
        </Field>
      </div>
    </Modal>
  );
}
