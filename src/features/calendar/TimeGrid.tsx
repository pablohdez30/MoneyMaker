/** Vistas de día y semana: rejilla horaria con fila de «todo el día». */
import { useLayoutEffect, useMemo, useRef, type MouseEvent } from 'react';
import { cx } from '@/components/ui';
import type { CalEntry } from '@/lib/calendar';
import { WEEKDAY_ABBR, fmtDate, isoWeekday, minToTime, weekNumber } from '@/lib/dates';
import type { ISODate } from '@/types';
import { EntryChip, TimeBlock } from './EntryChip';
import { HOUR_H, entryDuration, hourRange, layoutDay, useCal, useNowMinutes } from './shared';

const MAX_ALL_DAY = 3;

export function TimeGrid({
  days,
  byDate,
  dayStartHour,
  dayEndHour,
  height,
  showWeekNumber,
  focusDate,
}: {
  days: ISODate[];
  byDate: Map<ISODate, CalEntry[]>;
  dayStartHour: number;
  dayEndHour: number;
  height: number;
  showWeekNumber: boolean;
  /** Día que debe quedar a la vista al abrir (en móvil la semana se desplaza en horizontal). */
  focusDate: ISODate;
}) {
  const ctx = useCal();
  const scroller = useRef<HTMLDivElement>(null);
  const now = useNowMinutes();
  const single = days.length === 1;

  const visible = useMemo(() => days.flatMap((d) => byDate.get(d) ?? []), [days, byDate]);
  const { startHour, endHour } = useMemo(() => hourRange(visible, dayStartHour, dayEndHour), [visible, dayStartHour, dayEndHour]);
  const startMin = startHour * 60;
  const endMin = endHour * 60;
  const totalH = (endHour - startHour) * HOUR_H;
  const hours = Array.from({ length: endHour - startHour }, (_, i) => startHour + i);

  // Al abrir, la rejilla se coloca cerca de la hora actual (o de las 8:00).
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const ref = days.includes(ctx.today) ? now : 8 * 60;
    el.scrollTop = Math.max(0, ((ref - startMin - 75) / 60) * HOUR_H);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // En pantallas estrechas, la semana se desplaza hasta el día elegido.
  const first = days[0];
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const col = el.querySelector<HTMLElement>(`[data-col="${focusDate}"]`);
    const gutter = el.querySelector<HTMLElement>('[data-gutter]');
    if (!col) return;
    const left = col.getBoundingClientRect().left - el.getBoundingClientRect().left + el.scrollLeft - (gutter?.offsetWidth ?? 0);
    el.scrollLeft = Math.max(0, left);
  }, [first, days.length, focusDate]);

  const template = `var(--cal-gutter) repeat(${days.length}, minmax(var(--cal-col-min), 1fr))`;
  const lines = `repeating-linear-gradient(to bottom, var(--border) 0, var(--border) 1px, transparent 1px, transparent ${HOUR_H}px), repeating-linear-gradient(to bottom, transparent 0, transparent ${HOUR_H / 2}px, color-mix(in srgb, var(--border) 45%, transparent) ${HOUR_H / 2}px, color-mix(in srgb, var(--border) 45%, transparent) ${HOUR_H / 2 + 1}px, transparent ${HOUR_H / 2 + 1}px, transparent ${HOUR_H}px)`;

  const onColumnClick = (e: MouseEvent<HTMLDivElement>, date: ISODate) => {
    if (e.target !== e.currentTarget) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const raw = startMin + ((e.clientY - rect.top) / HOUR_H) * 60;
    const minutes = Math.max(startMin, Math.min(Math.floor(raw / 30) * 30, Math.min(endMin, 24 * 60) - 30));
    ctx.requestCreate({ date, start: minToTime(minutes) }, null);
  };

  const dragDur = ctx.dragging ? entryDuration(ctx.dragging) : 60;

  return (
    <div
      ref={scroller}
      className={cx(
        'relative overflow-auto overscroll-contain rounded-2xl border border-line bg-surface shadow-card',
        '[--cal-gutter:2.75rem] sm:[--cal-gutter:3.25rem]',
        single ? '[--cal-col-min:0px]' : '[--cal-col-min:calc((100vw-2rem-2.75rem-2px)/3)] sm:[--cal-col-min:0px]',
      )}
      style={{ height }}
    >
      <div className="grid min-w-full" style={{ gridTemplateColumns: template }}>
        {/* Cabecera fija: días y fila «todo el día» */}
        <div className="sticky top-0 z-20 col-span-full grid border-b border-line bg-surface" style={{ gridTemplateColumns: template }}>
          <div data-gutter className="sticky left-0 z-10 flex items-end justify-center bg-surface pb-1.5 text-[10px] font-medium text-faint">
            {showWeekNumber && <span title={`Semana ${weekNumber(days[0])}`}>S{weekNumber(days[0])}</span>}
          </div>
          {days.map((date) => {
            const isToday = date === ctx.today;
            return (
              <button
                key={date}
                type="button"
                onClick={() => ctx.goToDay(date)}
                title={`Ver el ${fmtDate(date, "EEEE d 'de' MMMM")}`}
                className="flex min-w-0 flex-col items-center gap-0.5 border-l border-line py-1.5 transition hover:bg-surface-2"
              >
                <span className={cx('text-[10.5px] font-medium uppercase tracking-wide', isToday ? 'text-accent' : 'text-faint')}>
                  {WEEKDAY_ABBR[isoWeekday(date) - 1]}
                </span>
                <span
                  className={cx(
                    'tabular flex size-7 items-center justify-center rounded-full text-sm font-semibold',
                    isToday ? 'bg-accent text-accent-fg' : 'text-ink',
                  )}
                >
                  {Number(date.slice(8))}
                </span>
              </button>
            );
          })}
          <div className="sticky left-0 z-10 flex items-center justify-end border-t border-line bg-surface pr-1.5 text-right text-[9px] leading-[1.15] text-faint">
            todo
            <br />
            el día
          </div>
          {days.map((date) => {
            const all = (byDate.get(date) ?? []).filter((e) => e.allDay || !e.start);
            const max = single ? 8 : MAX_ALL_DAY;
            const shown = all.length > max ? all.slice(0, max - 1) : all;
            const isDrop = ctx.drop?.kind === 'allday' && ctx.drop.date === date;
            return (
              <div
                key={date}
                data-cal-drop="allday"
                data-date={date}
                onClick={(e) => {
                  if ((e.target as HTMLElement).closest('button')) return;
                  ctx.requestCreate({ date, start: null }, e.currentTarget);
                }}
                className={cx(
                  'min-h-8 min-w-0 cursor-pointer space-y-0.5 border-l border-t border-line p-0.5 transition-colors',
                  isDrop && 'bg-accent/15 ring-2 ring-inset ring-accent/50',
                )}
              >
                {shown.map((entry) => (
                  <EntryChip key={entry.key} entry={entry} />
                ))}
                {all.length > shown.length && (
                  <button
                    type="button"
                    onClick={() => ctx.goToDay(date)}
                    className="block w-full rounded px-1.5 text-left text-[11px] leading-5 text-muted hover:text-ink"
                  >
                    +{all.length - shown.length} más
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {/* Horas */}
        <div className="sticky left-0 z-10 select-none bg-surface" style={{ height: totalH }}>
          {hours.slice(1).map((h) => (
            <span
              key={h}
              className="tabular absolute right-1.5 -translate-y-1/2 text-[10px] text-faint"
              style={{ top: (h - startHour) * HOUR_H }}
            >
              {String(h).padStart(2, '0')}:00
            </span>
          ))}
        </div>

        {/* Columnas de los días */}
        {days.map((date) => {
          const isToday = date === ctx.today;
          const weekend = isoWeekday(date) >= 6;
          const items = layoutDay(byDate.get(date) ?? [], startMin, endMin);
          const drop = ctx.drop?.kind === 'time' && ctx.drop.date === date ? ctx.drop.minutes : null;
          const slot = ctx.createReq && ctx.createReq.date === date && ctx.createReq.start ? ctx.createReq.start : null;
          const slotMin = slot ? Number(slot.slice(0, 2)) * 60 + Number(slot.slice(3)) : null;
          return (
            <div
              key={date}
              data-col={date}
              data-cal-drop="time"
              data-date={date}
              data-start-min={startMin}
              data-end-min={endMin}
              data-hour-h={HOUR_H}
              onClick={(e) => onColumnClick(e, date)}
              className={cx(
                'relative min-w-0 cursor-pointer select-none border-l border-line',
                isToday ? 'bg-accent/[0.04]' : weekend && 'bg-surface-2/40',
              )}
              style={{ height: totalH, backgroundImage: lines }}
            >
              {items.map((item) => (
                <TimeBlock key={item.entry.key} item={item} />
              ))}
              {slotMin !== null && (
                <div
                  ref={ctx.slotAnchor}
                  className="tabular pointer-events-none absolute inset-x-0.5 z-[2] rounded-md border border-dashed border-accent bg-accent/10 px-1.5 py-0.5 text-[11px] font-medium text-accent"
                  style={{ top: ((slotMin - startMin) / 60) * HOUR_H, height: HOUR_H }}
                >
                  {slot}
                </div>
              )}
              {drop !== null && (
                <div
                  className="tabular pointer-events-none absolute inset-x-0.5 z-[3] rounded-md border-2 border-dashed border-accent bg-accent/15 px-1.5 py-0.5 text-[11px] font-semibold text-accent"
                  style={{
                    top: ((drop - startMin) / 60) * HOUR_H,
                    height: Math.max(22, (Math.min(dragDur, endMin - drop) / 60) * HOUR_H),
                  }}
                >
                  {minToTime(drop)}
                </div>
              )}
              {isToday && now >= startMin && now <= endMin && (
                <div className="pointer-events-none absolute inset-x-0 z-[4]" style={{ top: ((now - startMin) / 60) * HOUR_H }} aria-hidden>
                  <div className="h-0.5 -translate-y-1/2 bg-danger" />
                  <span className="absolute -left-1 top-0 size-2.5 -translate-y-1/2 rounded-full bg-danger" />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
