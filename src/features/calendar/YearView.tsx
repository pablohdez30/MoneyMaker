/** Vista de año: doce minimeses con los días señalados. */
import { useMemo } from 'react';
import { cx } from '@/components/ui';
import type { CalEntry } from '@/lib/calendar';
import { WEEKDAY_LETTER, capitalize, fmtDate, monthGrid } from '@/lib/dates';
import { contrastOn } from '@/lib/format';
import type { ISODate } from '@/types';
import { useCal } from './shared';

interface DayMark {
  /** Color del examen de ese día (si lo hay). */
  exam: string | null;
  dots: string[];
  count: number;
}

export function YearView({ date, entries }: { date: ISODate; entries: CalEntry[] }) {
  const ctx = useCal();
  const year = date.slice(0, 4);

  // Solo lo puntual: las clases, las sesiones de estudio y las repeticiones llenarían todos los días.
  const marks = useMemo(() => {
    const map = new Map<ISODate, DayMark>();
    for (const e of entries) {
      if (e.type === 'class' || e.type === 'study' || e.recurring) continue;
      const m = map.get(e.date) ?? { exam: null, dots: [], count: 0 };
      m.count += 1;
      if (e.type === 'exam') m.exam = m.exam ?? e.color;
      else if (m.dots.length < 3 && !m.dots.includes(e.color)) m.dots.push(e.color);
      map.set(e.date, m);
    }
    return map;
  }, [entries]);

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
        {Array.from({ length: 12 }, (_, i) => {
          const month = `${year}-${String(i + 1).padStart(2, '0')}-01`;
          const prefix = month.slice(0, 7);
          const current = ctx.today.startsWith(prefix);
          return (
            <section key={month} className="rounded-2xl border border-line bg-surface p-2.5 shadow-card sm:p-3">
              <button
                type="button"
                onClick={() => ctx.goToMonth(month)}
                title={`Ver ${fmtDate(month, 'MMMM yyyy')}`}
                className={cx(
                  'mb-1 w-full rounded-lg px-1.5 py-1 text-left text-sm font-semibold transition hover:bg-surface-2',
                  current ? 'text-accent' : 'text-ink',
                )}
              >
                {capitalize(fmtDate(month, 'MMMM'))}
              </button>
              <div className="grid grid-cols-7 text-center text-[9px] font-medium uppercase text-faint">
                {WEEKDAY_LETTER.map((l, d) => (
                  <span key={d} className="py-0.5">
                    {l}
                  </span>
                ))}
              </div>
              <div className="grid grid-cols-7">
                {monthGrid(month)
                  .flat()
                  .map((d) => {
                    if (!d.startsWith(prefix)) return <span key={d} />;
                    const mark = marks.get(d);
                    const isToday = d === ctx.today;
                    const label = `${fmtDate(d, "d 'de' MMMM")}${mark ? ` · ${mark.count} ${mark.count === 1 ? 'entrada' : 'entradas'}${mark.exam ? ' (examen)' : ''}` : ''}`;
                    return (
                      <button
                        key={d}
                        type="button"
                        onClick={() => ctx.goToDay(d)}
                        aria-label={label}
                        title={label}
                        className="group relative flex aspect-square min-h-7 items-center justify-center"
                      >
                        <span
                          className={cx(
                            'tabular flex size-6 items-center justify-center rounded-full text-[11px] transition sm:size-7 sm:text-xs',
                            !mark?.exam && 'group-hover:bg-surface-2',
                            isToday && !mark?.exam && 'font-bold text-accent ring-1 ring-accent',
                            isToday && mark?.exam && 'ring-2 ring-accent ring-offset-1 ring-offset-surface',
                            !isToday && !mark?.exam && 'text-ink',
                            mark?.exam && 'font-semibold',
                          )}
                          style={mark?.exam ? { backgroundColor: mark.exam, color: contrastOn(mark.exam) } : undefined}
                        >
                          {Number(d.slice(8))}
                        </span>
                        {mark && mark.dots.length > 0 && (
                          <span className="absolute bottom-0 flex gap-px">
                            {mark.dots.map((c) => (
                              <span key={c} className="size-1 rounded-full" style={{ backgroundColor: c }} />
                            ))}
                          </span>
                        )}
                      </button>
                    );
                  })}
              </div>
            </section>
          );
        })}
      </div>
      <p className="flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-xs text-muted">
        <span className="inline-flex items-center gap-1.5">
          <span className="size-3.5 rounded-full bg-danger" aria-hidden /> Día con examen (color de la asignatura)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="flex gap-px" aria-hidden>
            <span className="size-1.5 rounded-full bg-accent" />
            <span className="size-1.5 rounded-full bg-warn" />
          </span>
          Tareas, entregas y eventos
        </span>
        <span className="text-faint">No se señalan las clases, las sesiones de estudio ni las repeticiones.</span>
      </p>
    </div>
  );
}
