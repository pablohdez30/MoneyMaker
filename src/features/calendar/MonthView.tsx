/** Vista de mes: seis semanas con fichas por entrada (o puntos en móvil). */
import { Plus } from 'lucide-react';
import { Button, EmptyState, cx } from '@/components/ui';
import type { CalEntry, EntryType } from '@/lib/calendar';
import { WEEKDAY_ABBR, addDaysISO, capitalize, fmtDate, monthStartISO, relativeDay, weekNumber, weekStartISO } from '@/lib/dates';
import type { ISODate } from '@/types';
import { EntryChip, EntryRow } from './EntryChip';
import { useCal } from './shared';

const HEADER_H = 30;
/** Alto de una ficha (20 px) más su separación. */
const CHIP_H = 22;
const MORE_H = 18;

/** En el mes no cabe todo: primero lo que no se puede pasar por alto. */
const RANK: Record<EntryType, number> = {
  exam: 0,
  delivery: 1,
  assignment: 1,
  task: 2,
  event: 3,
  personal: 3,
  other: 3,
  study: 4,
  class: 5,
};

function byImportance(entries: CalEntry[]): CalEntry[] {
  return [...entries].sort((a, b) => Number(a.done) - Number(b.done) || RANK[a.type] - RANK[b.type]);
}

export function MonthView({
  date,
  byDate,
  height,
  showWeekends,
  showWeekNumbers,
  onSelect,
}: {
  /** Día seleccionado (define el mes que se muestra). */
  date: ISODate;
  byDate: Map<ISODate, CalEntry[]>;
  height: number;
  showWeekends: boolean;
  showWeekNumbers: boolean;
  onSelect: (date: ISODate) => void;
}) {
  const ctx = useCal();
  const prefix = date.slice(0, 7);
  const first = weekStartISO(monthStartISO(date));
  const weeks = Array.from({ length: 6 }, (_, w) =>
    Array.from({ length: showWeekends ? 7 : 5 }, (_, d) => addDaysISO(first, w * 7 + d)),
  );
  const cols = showWeekends ? 7 : 5;
  const template = `${showWeekNumbers ? '1.75rem ' : ''}repeat(${cols}, minmax(0, 1fr))`;

  const gridH = ctx.compact ? undefined : Math.max(height, 6 * 88 + HEADER_H);
  const rowH = gridH ? (gridH - HEADER_H) / 6 : 0;
  // Hueco para fichas: fila menos borde, relleno, número del día y separación.
  const avail = rowH - 1 - 8 - 24 - 2;
  const fitAll = Math.max(1, Math.floor((avail + 2) / CHIP_H));
  const fitWithMore = Math.max(1, Math.floor((avail - MORE_H) / CHIP_H));

  const selectedEntries = byDate.get(date) ?? [];

  return (
    <div className="space-y-4">
      <div
        className="flex flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-card"
        style={gridH ? { height: gridH } : undefined}
      >
        <div className="grid shrink-0 border-b border-line" style={{ gridTemplateColumns: template, height: HEADER_H }}>
          {showWeekNumbers && <span />}
          {WEEKDAY_ABBR.slice(0, cols).map((name, i) => (
            <span
              key={name}
              className={cx('flex items-center justify-center text-[10.5px] font-medium uppercase tracking-wide', i >= 5 ? 'text-faint/80' : 'text-faint')}
            >
              {name}
            </span>
          ))}
        </div>
        <div className="grid min-h-0 flex-1" style={{ gridTemplateRows: 'repeat(6, minmax(0, 1fr))' }}>
          {weeks.map((week) => (
            <div key={week[0]} className="grid min-h-0 border-b border-line last:border-b-0" style={{ gridTemplateColumns: template }}>
              {showWeekNumbers && (
                <span className="tabular flex items-start justify-center pt-2 text-[10px] text-faint" title={`Semana ${weekNumber(week[0])}`}>
                  {weekNumber(week[0])}
                </span>
              )}
              {week.map((d, i) => {
                const entries = byImportance(byDate.get(d) ?? []);
                const inMonth = d.startsWith(prefix);
                const isToday = d === ctx.today;
                const isSelected = d === date;
                const isDrop = ctx.drop?.kind === 'day' && ctx.drop.date === d;
                const dayNum = Number(d.slice(8));
                const number = (
                  <span
                    data-daynum
                    className={cx(
                      'tabular flex items-center justify-center rounded-full text-xs',
                      ctx.compact ? 'size-7' : 'size-6',
                      isToday
                        ? 'bg-accent font-semibold text-accent-fg'
                        : isSelected && ctx.compact
                          ? 'bg-surface-3 font-semibold text-ink'
                          : inMonth
                            ? 'text-ink'
                            : 'text-faint',
                    )}
                  >
                    {dayNum}
                  </span>
                );
                const cellClass = cx(
                  'relative min-h-0 min-w-0 transition-colors',
                  (i > 0 || showWeekNumbers) && 'border-l border-line',
                  !inMonth && 'bg-surface-2/50',
                  isDrop && 'bg-accent/15 ring-2 ring-inset ring-accent/60',
                );

                if (ctx.compact) {
                  // Móvil: número y puntos; el detalle del día se ve debajo.
                  const dots = entries.slice(0, 4);
                  return (
                    <button
                      key={d}
                      type="button"
                      data-cal-drop="day"
                      data-date={d}
                      aria-label={`${fmtDate(d, "EEEE d 'de' MMMM")}: ${entries.length} ${entries.length === 1 ? 'entrada' : 'entradas'}`}
                      aria-pressed={isSelected}
                      onClick={(e) => {
                        if (isSelected) ctx.requestCreate({ date: d, start: null }, e.currentTarget);
                        else onSelect(d);
                      }}
                      className={cx(cellClass, 'flex min-h-[54px] flex-col items-center gap-1 pb-1.5 pt-1', isSelected && !isDrop && 'bg-accent/[0.07]')}
                    >
                      {number}
                      <span className="flex h-1.5 items-center gap-[3px]">
                        {dots.map((e) => (
                          <span
                            key={e.key}
                            className={cx('rounded-full', e.type === 'exam' ? 'size-[7px]' : 'size-[5px]', e.done && 'opacity-40')}
                            style={{ backgroundColor: e.color }}
                          />
                        ))}
                        {entries.length > dots.length && <span className="text-[8px] font-bold leading-none text-faint">+</span>}
                      </span>
                    </button>
                  );
                }

                const shown = entries.length > fitAll ? entries.slice(0, fitWithMore) : entries;
                return (
                  <div
                    key={d}
                    data-cal-drop="day"
                    data-date={d}
                    onClick={(e) => {
                      if ((e.target as HTMLElement).closest('button')) return;
                      const anchor = e.currentTarget.querySelector<HTMLElement>('[data-daynum]') ?? e.currentTarget;
                      ctx.requestCreate({ date: d, start: null }, anchor);
                    }}
                    className={cx(cellClass, 'flex cursor-pointer flex-col gap-0.5 overflow-hidden p-1')}
                  >
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => ctx.goToDay(d)}
                        title={`Ver el ${fmtDate(d, "d 'de' MMMM")}`}
                        className="rounded-full transition hover:ring-2 hover:ring-line-strong"
                      >
                        {number}
                      </button>
                      {dayNum === 1 && <span className="truncate text-[11px] font-medium text-muted">{fmtDate(d, 'MMM')}</span>}
                    </div>
                    {shown.map((entry) => (
                      <EntryChip key={entry.key} entry={entry} dense />
                    ))}
                    {entries.length > shown.length && (
                      <button
                        type="button"
                        onClick={() => ctx.goToDay(d)}
                        className="shrink-0 rounded px-1.5 text-left text-[11px] font-medium leading-[18px] text-muted hover:bg-surface-2 hover:text-ink"
                      >
                        +{entries.length - shown.length} más
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>

      {ctx.compact && (
        <section aria-label="Día seleccionado" className="rounded-2xl border border-line bg-surface p-2 shadow-card">
          <div className="flex items-center gap-2 px-2 pb-1 pt-1.5">
            <div className="min-w-0 flex-1">
              <h2 className="truncate text-sm font-semibold text-ink">{capitalize(fmtDate(date, "EEEE, d 'de' MMMM"))}</h2>
              <p className="text-xs text-muted">{relativeDay(date, ctx.today)}</p>
            </div>
            <Button size="sm" variant="soft" icon={<Plus className="size-4" />} onClick={(e) => ctx.requestCreate({ date, start: null }, e.currentTarget)}>
              Añadir
            </Button>
          </div>
          {selectedEntries.length === 0 ? (
            <EmptyState className="py-6" title="Nada programado" description="Pulsa «Añadir» para crear un evento, un examen, una tarea o una sesión de estudio." />
          ) : (
            <>
              <ul>
                {selectedEntries.map((entry) => (
                  <li key={entry.key}>
                    <EntryRow entry={entry} draggable />
                  </li>
                ))}
              </ul>
              {selectedEntries.some((e) => e.movable) && (
                <p className="px-2 pb-1 pt-1.5 text-[11px] text-faint">Mantén pulsada una entrada y arrástrala a otro día para cambiarla de fecha.</p>
              )}
            </>
          )}
        </section>
      )}
    </div>
  );
}
