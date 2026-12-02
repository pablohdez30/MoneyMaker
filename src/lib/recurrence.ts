import { addMonths, addYears } from 'date-fns';
import { WEEKDAY_NAMES, addDaysISO, diffDays, fmtDate, fromISO, isoWeekday, toISO, weekStartISO } from './dates';
import type { ISODate, Recurrence } from '@/types';

const HARD_LIMIT = 2000;

function validInterval(rule: Recurrence): number {
  return Math.max(1, Math.floor(rule.interval || 1));
}

/**
 * Fechas de una serie repetida dentro de [from, to] (ambos incluidos).
 * `start` es la fecha de la primera ocurrencia.
 */
export function occurrencesBetween(
  start: ISODate,
  rule: Recurrence | null,
  from: ISODate,
  to: ISODate,
  exceptions: ISODate[] = [],
): ISODate[] {
  if (!rule) return start >= from && start <= to && !exceptions.includes(start) ? [start] : [];
  const interval = validInterval(rule);
  const last = rule.until && rule.until < to ? rule.until : to;
  if (last < start || last < from) return [];
  const skip = new Set(exceptions);
  const out: ISODate[] = [];
  const push = (d: ISODate) => {
    if (d >= start && d >= from && d <= last && !skip.has(d)) out.push(d);
  };

  if (rule.freq === 'daily') {
    const first = Math.max(0, Math.ceil(diffDays(from, start) / interval));
    for (let k = first, n = 0; n < HARD_LIMIT; k++, n++) {
      const d = addDaysISO(start, k * interval);
      if (d > last) break;
      push(d);
    }
  } else if (rule.freq === 'weekly') {
    const days = (rule.weekdays?.length ? [...rule.weekdays] : [isoWeekday(start)]).sort((a, b) => a - b);
    const week0 = weekStartISO(start);
    const firstWeek = Math.max(0, Math.floor(diffDays(from, week0) / 7 / interval));
    for (let k = firstWeek, n = 0; n < HARD_LIMIT; k++, n++) {
      const weekStart = addDaysISO(week0, k * interval * 7);
      if (weekStart > last) break;
      for (const wd of days) push(addDaysISO(weekStart, wd - 1));
    }
  } else {
    const base = fromISO(start);
    for (let k = 0; k < HARD_LIMIT; k++) {
      const d = toISO(rule.freq === 'monthly' ? addMonths(base, k * interval) : addYears(base, k * interval));
      if (d > last) break;
      push(d);
    }
  }
  return out;
}

/** Primera ocurrencia estrictamente posterior a `after` (o null si la serie termina). */
export function nextOccurrence(start: ISODate, rule: Recurrence, after: ISODate): ISODate | null {
  const from = addDaysISO(after > start ? after : start, 1);
  // Ventana suficiente para cualquier frecuencia razonable.
  const span = rule.freq === 'yearly' ? 366 * (validInterval(rule) + 1) : rule.freq === 'monthly' ? 32 * (validInterval(rule) + 1) : 8 * (validInterval(rule) + 1);
  const found = occurrencesBetween(start, rule, from, addDaysISO(from, span));
  return found[0] ?? null;
}

/** Descripción legible: «Cada 2 semanas los lunes y jueves, hasta el 20 jun 2027». */
export function describeRecurrence(rule: Recurrence | null, start?: ISODate): string {
  if (!rule) return 'No se repite';
  const n = validInterval(rule);
  let text: string;
  switch (rule.freq) {
    case 'daily':
      text = n === 1 ? 'Cada día' : `Cada ${n} días`;
      break;
    case 'weekly': {
      const days = (rule.weekdays?.length ? rule.weekdays : start ? [isoWeekday(start)] : []).slice().sort((a, b) => a - b);
      const names = days.map((d) => WEEKDAY_NAMES[d - 1]);
      const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} y ${names[names.length - 1]}` : names[0];
      text = (n === 1 ? 'Cada semana' : `Cada ${n} semanas`) + (list ? ` (${list})` : '');
      break;
    }
    case 'monthly':
      text = n === 1 ? 'Cada mes' : `Cada ${n} meses`;
      break;
    default:
      text = n === 1 ? 'Cada año' : `Cada ${n} años`;
  }
  if (rule.until) text += `, hasta el ${fmtDate(rule.until, 'd MMM yyyy')}`;
  return text;
}
