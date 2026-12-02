import { useRef, useState } from 'react';
import { Calendar, ChevronLeft, ChevronRight, X } from 'lucide-react';
import {
  WEEKDAY_LETTER,
  addDaysISO,
  addMonthsISO,
  capitalize,
  fmtDate,
  friendlyDate,
  fmtShort,
  monthGrid,
  todayISO,
} from '@/lib/dates';
import type { ISODate } from '@/types';
import { Popover } from './Overlay';
import { cx } from './cx';

/**
 * Mes en miniatura (semanas de lunes a domingo). Se usa en el selector de
 * fecha y en la vista anual del calendario.
 */
export function MiniMonth({
  month,
  selected,
  onSelect,
  marks,
  min,
  max,
  compact,
}: {
  /** Cualquier fecha del mes a mostrar. */
  month: ISODate;
  selected?: ISODate | null;
  onSelect?: (date: ISODate) => void;
  /** Colores de los puntos a dibujar bajo cada día. */
  marks?: Map<ISODate, string[]> | Record<ISODate, string[]>;
  min?: ISODate | null;
  max?: ISODate | null;
  compact?: boolean;
}) {
  const today = todayISO();
  const weeks = monthGrid(month);
  const prefix = month.slice(0, 7);
  const getMarks = (d: ISODate) => (marks instanceof Map ? marks.get(d) : marks?.[d]) ?? [];
  return (
    <div className="select-none">
      <div className="grid grid-cols-7 text-center text-[10px] font-medium uppercase text-faint">
        {WEEKDAY_LETTER.map((l, i) => (
          <span key={i} className={cx('py-1', i >= 5 && 'opacity-70')}>
            {l}
          </span>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-y-0.5">
        {weeks.flat().map((d) => {
          const inMonth = d.startsWith(prefix);
          const isSelected = selected === d;
          const isToday = d === today;
          const disabled = (min && d < min) || (max && d > max) || !onSelect;
          const dots = getMarks(d);
          return (
            <button
              key={d}
              type="button"
              disabled={!!disabled && !!onSelect}
              tabIndex={onSelect ? 0 : -1}
              aria-label={fmtDate(d, "d 'de' MMMM 'de' yyyy")}
              aria-pressed={isSelected}
              onClick={() => onSelect?.(d)}
              className={cx(
                'relative mx-auto flex items-center justify-center rounded-full text-[13px] tabular transition',
                compact ? 'size-7 text-xs' : 'size-9',
                !inMonth && 'text-faint/60',
                inMonth && !isSelected && 'text-ink',
                onSelect && !isSelected && 'hover:bg-surface-2',
                isToday && !isSelected && 'font-semibold text-accent',
                isSelected && 'bg-accent font-semibold text-accent-fg',
                !onSelect && 'cursor-default',
                disabled && onSelect && 'opacity-30',
              )}
            >
              {Number(d.slice(8))}
              {dots.length > 0 && (
                <span className="absolute bottom-0.5 flex gap-px">
                  {dots.slice(0, 3).map((c, i) => (
                    <span key={i} className="size-1 rounded-full" style={{ backgroundColor: isSelected ? 'currentColor' : c }} />
                  ))}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Selector de fecha en español con semanas que empiezan en lunes. */
export function DateField({
  value,
  onChange,
  placeholder = 'Sin fecha',
  clearable = true,
  min,
  max,
  className,
  id,
  invalid,
}: {
  value: ISODate | null;
  onChange: (value: ISODate | null) => void;
  placeholder?: string;
  clearable?: boolean;
  min?: ISODate | null;
  max?: ISODate | null;
  className?: string;
  id?: string;
  invalid?: boolean;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState<ISODate>(value ?? todayISO());
  const today = todayISO();

  const pick = (d: ISODate | null) => {
    onChange(d);
    setOpen(false);
  };

  const shortcuts: { label: string; date: ISODate }[] = [
    { label: 'Hoy', date: today },
    { label: 'Mañana', date: addDaysISO(today, 1) },
    { label: 'En una semana', date: addDaysISO(today, 7) },
  ].filter((s) => (!min || s.date >= min) && (!max || s.date <= max));

  return (
    <>
      <div className={cx('relative min-w-0', className)}>
        <button
          ref={ref}
          id={id}
          type="button"
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => {
            setMonth(value ?? today);
            setOpen((o) => !o);
          }}
          className={cx(
            'flex h-10 w-full items-center gap-2 rounded-xl border bg-surface px-3 text-left text-sm transition',
            'focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20',
            invalid ? 'border-danger' : 'border-line',
            value ? 'text-ink' : 'text-faint',
            clearable && value && 'pr-9',
          )}
        >
          <Calendar className="size-4 shrink-0 text-faint" aria-hidden />
          <span className="truncate">{value ? capitalize(fmtShort(value)) : placeholder}</span>
        </button>
        {clearable && value && (
          <button
            type="button"
            aria-label="Quitar fecha"
            onClick={() => onChange(null)}
            className="absolute right-1.5 top-1/2 flex size-7 -translate-y-1/2 items-center justify-center rounded-md text-faint hover:bg-surface-2 hover:text-ink"
          >
            <X className="size-3.5" />
          </button>
        )}
      </div>
      <Popover anchor={ref} open={open} onClose={() => setOpen(false)} className="w-[296px] p-3">
        <div role="dialog" aria-label="Elegir fecha">
          <div className="mb-2 flex items-center justify-between">
            <button
              type="button"
              aria-label="Mes anterior"
              onClick={() => setMonth(addMonthsISO(month, -1))}
              className="flex size-8 items-center justify-center rounded-lg text-muted hover:bg-surface-2"
            >
              <ChevronLeft className="size-4" />
            </button>
            <span className="text-sm font-semibold text-ink">{capitalize(fmtDate(month, 'MMMM yyyy'))}</span>
            <button
              type="button"
              aria-label="Mes siguiente"
              onClick={() => setMonth(addMonthsISO(month, 1))}
              className="flex size-8 items-center justify-center rounded-lg text-muted hover:bg-surface-2"
            >
              <ChevronRight className="size-4" />
            </button>
          </div>
          <MiniMonth month={month} selected={value} onSelect={pick} min={min} max={max} />
          <div className="mt-2 flex flex-wrap gap-1.5 border-t border-line pt-2.5">
            {shortcuts.map((s) => (
              <button
                key={s.label}
                type="button"
                onClick={() => pick(s.date)}
                className="rounded-lg bg-surface-2 px-2.5 py-1 text-xs font-medium text-muted hover:text-ink"
              >
                {s.label}
              </button>
            ))}
            {clearable && value && (
              <button
                type="button"
                onClick={() => pick(null)}
                className="ml-auto rounded-lg px-2.5 py-1 text-xs font-medium text-danger hover:bg-danger/10"
              >
                Quitar
              </button>
            )}
          </div>
        </div>
      </Popover>
    </>
  );
}

/** Texto corto para mostrar una fecha en listas («Hoy», «Mañana», «lun, 7 dic»). */
export function dateLabel(date: ISODate | null): string {
  return date ? capitalize(friendlyDate(date)) : 'Sin fecha';
}
