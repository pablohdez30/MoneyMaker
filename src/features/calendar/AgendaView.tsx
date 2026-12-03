/** Vista de agenda: lista por días de las próximas semanas. */
import { CalendarDays, Plus } from 'lucide-react';
import { Button, EmptyState, IconButton, cx } from '@/components/ui';
import type { CalEntry } from '@/lib/calendar';
import { addDaysISO, capitalize, dateRange, fmtDate, relativeDay } from '@/lib/dates';
import type { ISODate } from '@/types';
import { EntryRow } from './EntryChip';
import { useCal } from './shared';

export function AgendaView({
  from,
  weeks,
  byDate,
  onMore,
}: {
  from: ISODate;
  weeks: number;
  byDate: Map<ISODate, CalEntry[]>;
  onMore: () => void;
}) {
  const ctx = useCal();
  const to = addDaysISO(from, weeks * 7 - 1);
  // Se listan los días con algo programado; hoy aparece siempre.
  const days = dateRange(from, to).filter((d) => (byDate.get(d)?.length ?? 0) > 0 || d === ctx.today);
  const total = days.reduce((n, d) => n + (byDate.get(d)?.length ?? 0), 0);

  return (
    <div className="mx-auto max-w-3xl space-y-3">
      {total === 0 && (
        <div className="rounded-2xl border border-line bg-surface shadow-card">
          <EmptyState
            icon={<CalendarDays />}
            title="No hay nada programado en estas semanas"
            description={`Del ${fmtDate(from, 'd MMM')} al ${fmtDate(to, 'd MMM yyyy')}. Prueba a ver más semanas o revisa los filtros.`}
          />
        </div>
      )}
      {total > 0 &&
        days.map((d) => {
          const entries = byDate.get(d) ?? [];
          const isToday = d === ctx.today;
          return (
            <section key={d} className="rounded-2xl border border-line bg-surface p-2 shadow-card">
              <header className="flex items-center gap-2 px-2 pb-1 pt-1">
                <button
                  type="button"
                  onClick={() => ctx.goToDay(d)}
                  title="Ver el día"
                  className="flex min-w-0 flex-1 items-baseline gap-2 rounded-lg py-1 text-left"
                >
                  <span className={cx('truncate text-sm font-semibold', isToday ? 'text-accent' : 'text-ink')}>
                    {capitalize(fmtDate(d, "EEEE, d 'de' MMMM"))}
                  </span>
                  <span className="shrink-0 text-xs text-muted">{relativeDay(d, ctx.today)}</span>
                </button>
                <IconButton label={`Añadir el ${fmtDate(d, "d 'de' MMMM")}`} size="sm" onClick={(e) => ctx.requestCreate({ date: d, start: null }, e.currentTarget)}>
                  <Plus className="size-4" />
                </IconButton>
              </header>
              {entries.length === 0 ? (
                <p className="px-2 pb-2 text-sm text-muted">Nada programado.</p>
              ) : (
                <ul>
                  {entries.map((entry) => (
                    <li key={entry.key}>
                      <EntryRow entry={entry} />
                    </li>
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      <div className="flex flex-col items-center gap-1 pt-1">
        <Button variant="secondary" onClick={onMore}>
          Ver más
        </Button>
        <p className="text-xs text-faint">
          Mostrando hasta el {fmtDate(to, "d 'de' MMMM 'de' yyyy")}
        </p>
      </div>
    </div>
  );
}
