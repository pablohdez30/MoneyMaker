import { useState } from 'react';
import { Bell, Check, Plus, X } from 'lucide-react';
import { WEEKDAY_ABBR, isoWeekday, msToLocalDateTime, todayISO } from '@/lib/dates';
import { isHexColor, uid } from '@/lib/format';
import { describeRecurrence } from '@/lib/recurrence';
import { REMINDER_PRESETS, SUBJECT_COLORS, reminderLabel } from '@/state/defaults';
import { useCourseSubjects, useSubject } from '@/state/selectors';
import { useData } from '@/state/store';
import type { ID, ISODate, Recurrence, Reminder } from '@/types';
import { Button } from './Button';
import { DateField } from './DateField';
import { NumberInput, Select } from './Form';
import { cx } from './cx';
import { SUBJECT_ICONS, SubjectIcon } from './icons';

/* ───────────── Color e icono ───────────── */

export function ColorPicker({
  value,
  onChange,
  colors = SUBJECT_COLORS,
}: {
  value: string;
  onChange: (color: string) => void;
  colors?: string[];
}) {
  const custom = !colors.includes(value);
  return (
    <div className="flex flex-wrap items-center gap-2">
      {colors.map((c) => (
        <button
          key={c}
          type="button"
          aria-label={`Color ${c}`}
          aria-pressed={value === c}
          onClick={() => onChange(c)}
          className={cx(
            'flex size-8 items-center justify-center rounded-full transition hover:scale-110',
            value === c && 'ring-2 ring-offset-2 ring-offset-surface',
          )}
          style={{ backgroundColor: c, ['--tw-ring-color' as string]: c }}
        >
          {value === c && <Check className="size-4 text-white" strokeWidth={3} />}
        </button>
      ))}
      <label
        className={cx(
          'relative flex size-8 cursor-pointer items-center justify-center overflow-hidden rounded-full border border-dashed border-line-strong text-faint transition hover:scale-110',
          custom && 'ring-2 ring-offset-2 ring-offset-surface',
        )}
        style={custom ? { backgroundColor: value, borderColor: value, ['--tw-ring-color' as string]: value } : undefined}
        title="Color personalizado"
      >
        {!custom && <Plus className="size-4" />}
        <input
          type="color"
          aria-label="Color personalizado"
          value={isHexColor(value) ? value : '#3b82f6'}
          onChange={(e) => onChange(e.target.value)}
          className="absolute inset-0 cursor-pointer opacity-0"
        />
      </label>
    </div>
  );
}

export function IconPicker({ value, onChange, color }: { value: string; onChange: (icon: string) => void; color?: string }) {
  return (
    <div className="grid grid-cols-8 gap-1.5 sm:grid-cols-12">
      {Object.entries(SUBJECT_ICONS).map(([name, { label }]) => {
        const active = name === value;
        return (
          <button
            key={name}
            type="button"
            aria-label={label}
            title={label}
            aria-pressed={active}
            onClick={() => onChange(name)}
            className={cx(
              'flex aspect-square items-center justify-center rounded-lg transition',
              active ? 'text-white' : 'bg-surface-2 text-muted hover:text-ink',
            )}
            style={active ? { backgroundColor: color ?? 'var(--accent)' } : undefined}
          >
            <SubjectIcon name={name} className="size-4" />
          </button>
        );
      })}
    </div>
  );
}

/* ───────────── Asignaturas ───────────── */

export function SubjectSelect({
  value,
  onChange,
  allowNone = true,
  noneLabel = 'Sin asignatura',
  id,
  className,
}: {
  value: ID | null;
  onChange: (id: ID | null) => void;
  allowNone?: boolean;
  noneLabel?: string;
  id?: string;
  className?: string;
}) {
  const subjects = useCourseSubjects();
  const all = useData((s) => s.subjects);
  // Si la asignatura elegida no es del curso activo (o está archivada) se sigue mostrando.
  const extra = value && !subjects.some((s) => s.id === value) ? all.find((s) => s.id === value) : undefined;
  return (
    <Select id={id} className={className} value={value ?? ''} onChange={(e) => onChange(e.target.value || null)}>
      {(allowNone || !value) && <option value="">{noneLabel}</option>}
      {extra && <option value={extra.id}>{extra.name}</option>}
      {subjects.map((s) => (
        <option key={s.id} value={s.id}>
          {s.name || 'Sin nombre'}
        </option>
      ))}
    </Select>
  );
}

/** Punto de color + nombre de la asignatura. */
export function SubjectBadge({ subjectId, className, showIcon }: { subjectId: ID | null; className?: string; showIcon?: boolean }) {
  const subject = useSubject(subjectId);
  if (!subject) return null;
  return (
    <span className={cx('inline-flex min-w-0 max-w-full items-center gap-1.5 text-xs text-muted', className)}>
      {showIcon ? (
        <span style={{ color: subject.color }}>
          <SubjectIcon name={subject.icon} className="size-3.5" />
        </span>
      ) : (
        <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: subject.color }} aria-hidden />
      )}
      <span className="truncate">{subject.name}</span>
    </span>
  );
}

/** Icono de la asignatura sobre un fondo suave de su color. */
export function SubjectAvatar({ color, icon, size = 40 }: { color: string; icon: string; size?: number }) {
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-xl"
      style={{ width: size, height: size, backgroundColor: `color-mix(in srgb, ${color} 15%, transparent)`, color }}
    >
      <SubjectIcon name={icon} className={size >= 40 ? 'size-5' : 'size-4'} />
    </span>
  );
}

/* ───────────── Recordatorios ───────────── */

export function ReminderEditor({ value, onChange }: { value: Reminder[]; onChange: (value: Reminder[]) => void }) {
  const [custom, setCustom] = useState(false);
  const [at, setAt] = useState(() => msToLocalDateTime(Date.now() + 3600_000));
  const used = new Set(value.filter((r) => r.at === null).map((r) => r.offsetMin));
  const sorted = [...value].sort((a, b) => (a.at ?? '').localeCompare(b.at ?? '') || (a.offsetMin ?? 0) - (b.offsetMin ?? 0));

  return (
    <div className="space-y-2">
      {sorted.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {sorted.map((r) => (
            <li
              key={r.id}
              className="inline-flex items-center gap-1.5 rounded-lg bg-surface-2 py-1 pl-2 pr-1 text-xs text-ink"
            >
              <Bell className="size-3 text-muted" aria-hidden />
              {reminderLabel(r)}
              <button
                type="button"
                aria-label={`Quitar recordatorio: ${reminderLabel(r)}`}
                onClick={() => onChange(value.filter((x) => x.id !== r.id))}
                className="flex size-5 items-center justify-center rounded text-faint hover:bg-surface-3 hover:text-ink"
              >
                <X className="size-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <Select
        aria-label="Añadir recordatorio"
        value=""
        onChange={(e) => {
          const v = e.target.value;
          if (v === 'custom') setCustom(true);
          else if (v !== '') onChange([...value, { id: uid(), offsetMin: Number(v), at: null }]);
        }}
      >
        <option value="">Añadir recordatorio…</option>
        {REMINDER_PRESETS.filter((p) => !used.has(p.offsetMin)).map((p) => (
          <option key={p.offsetMin} value={p.offsetMin}>
            {p.label}
          </option>
        ))}
        <option value="custom">Fecha y hora personalizadas…</option>
      </Select>
      {custom && (
        <div className="flex items-center gap-2">
          <input
            type="datetime-local"
            aria-label="Fecha y hora del recordatorio"
            value={at}
            onChange={(e) => setAt(e.target.value)}
            className="h-10 min-w-0 flex-1 rounded-xl border border-line bg-surface px-3 text-sm text-ink focus:border-accent focus:outline-none"
          />
          <Button
            variant="soft"
            disabled={!at}
            onClick={() => {
              onChange([...value, { id: uid(), offsetMin: null, at: at.slice(0, 16) }]);
              setCustom(false);
            }}
          >
            Añadir
          </Button>
        </div>
      )}
    </div>
  );
}

/* ───────────── Repetición ───────────── */

export function RecurrenceEditor({
  value,
  onChange,
  startDate,
}: {
  value: Recurrence | null;
  onChange: (value: Recurrence | null) => void;
  /** Fecha de la primera ocurrencia (para la descripción y el día por defecto). */
  startDate?: ISODate | null;
}) {
  const start = startDate ?? todayISO();
  const unit = { daily: 'días', weekly: 'semanas', monthly: 'meses', yearly: 'años' } as const;
  return (
    <div className="space-y-2.5">
      <Select
        aria-label="Repetición"
        value={value?.freq ?? 'none'}
        onChange={(e) => {
          const freq = e.target.value;
          if (freq === 'none') onChange(null);
          else {
            onChange({
              freq: freq as Recurrence['freq'],
              interval: value?.interval ?? 1,
              weekdays: freq === 'weekly' ? (value?.weekdays?.length ? value.weekdays : [isoWeekday(start)]) : [],
              until: value?.until ?? null,
            });
          }
        }}
      >
        <option value="none">No se repite</option>
        <option value="daily">Cada día</option>
        <option value="weekly">Cada semana</option>
        <option value="monthly">Cada mes</option>
        <option value="yearly">Cada año</option>
      </Select>
      {value && (
        <div className="space-y-2.5 rounded-xl bg-surface-2 p-3">
          <div className="flex items-center gap-2 text-sm text-muted">
            <span>Cada</span>
            <NumberInput
              className="w-16"
              aria-label="Intervalo de repetición"
              value={value.interval}
              min={1}
              max={99}
              decimals={0}
              onChange={(n) => onChange({ ...value, interval: Math.max(1, Math.min(99, n ?? 1)) })}
            />
            <span>{unit[value.freq]}</span>
          </div>
          {value.freq === 'weekly' && (
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Días de la semana">
              {WEEKDAY_ABBR.map((name, i) => {
                const wd = i + 1;
                const on = value.weekdays.includes(wd);
                return (
                  <button
                    key={wd}
                    type="button"
                    aria-pressed={on}
                    onClick={() => {
                      const next = on ? value.weekdays.filter((d) => d !== wd) : [...value.weekdays, wd];
                      if (next.length > 0) onChange({ ...value, weekdays: next.sort((a, b) => a - b) });
                    }}
                    className={cx(
                      'h-8 min-w-10 rounded-lg px-2 text-xs font-medium capitalize transition',
                      on ? 'bg-accent text-accent-fg' : 'bg-surface text-muted hover:text-ink',
                    )}
                  >
                    {name}
                  </button>
                );
              })}
            </div>
          )}
          <div className="flex items-center gap-2 text-sm text-muted">
            <span className="shrink-0">Hasta</span>
            <DateField
              className="flex-1"
              value={value.until}
              onChange={(until) => onChange({ ...value, until })}
              placeholder="Sin fecha de fin"
              min={start}
            />
          </div>
          <p className="text-xs text-muted">{describeRecurrence(value, start)}</p>
        </div>
      )}
    </div>
  );
}
