import {
  addDays,
  addMonths,
  differenceInCalendarDays,
  endOfMonth,
  format,
  getISOWeek,
  startOfMonth,
  startOfWeek,
} from 'date-fns';
import { es } from 'date-fns/locale';
import type { HHMM, ISODate } from '@/types';

/** Semanas de lunes a domingo y textos en español en toda la aplicación. */
export const LOCALE = es;
export const WEEK_STARTS_ON = 1 as const;

export const WEEKDAY_NAMES = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
export const WEEKDAY_ABBR = ['lun', 'mar', 'mié', 'jue', 'vie', 'sáb', 'dom'];
export const WEEKDAY_LETTER = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
export const MONTH_NAMES = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
];

export function toISO(d: Date): ISODate {
  return format(d, 'yyyy-MM-dd');
}

/** Convierte `YYYY-MM-DD` en una fecha local (sin desfases de zona horaria). */
export function fromISO(s: ISODate): Date {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function isISODate(s: unknown): s is ISODate {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  return toISO(fromISO(s)) === s;
}

export function todayISO(): ISODate {
  return toISO(new Date());
}

export function addDaysISO(s: ISODate, n: number): ISODate {
  return toISO(addDays(fromISO(s), n));
}

export function addMonthsISO(s: ISODate, n: number): ISODate {
  return toISO(addMonths(fromISO(s), n));
}

/** Días naturales de `b` a `a` (positivo si `a` es posterior). */
export function diffDays(a: ISODate, b: ISODate): number {
  return differenceInCalendarDays(fromISO(a), fromISO(b));
}

/** Día de la semana ISO: 1 = lunes … 7 = domingo. */
export function isoWeekday(s: ISODate): number {
  const d = fromISO(s).getDay();
  return d === 0 ? 7 : d;
}

export function weekStartISO(s: ISODate): ISODate {
  return toISO(startOfWeek(fromISO(s), { weekStartsOn: WEEK_STARTS_ON }));
}

/** Los 7 días (lunes → domingo) de la semana que contiene `s`. */
export function weekDays(s: ISODate): ISODate[] {
  const start = weekStartISO(s);
  return Array.from({ length: 7 }, (_, i) => addDaysISO(start, i));
}

export function monthStartISO(s: ISODate): ISODate {
  return toISO(startOfMonth(fromISO(s)));
}

export function monthEndISO(s: ISODate): ISODate {
  return toISO(endOfMonth(fromISO(s)));
}

/** Semanas completas (lunes → domingo) que cubren el mes de `s`. */
export function monthGrid(s: ISODate): ISODate[][] {
  const first = weekStartISO(monthStartISO(s));
  const last = monthEndISO(s);
  const weeks: ISODate[][] = [];
  let cursor = first;
  while (cursor <= last || weeks.length < 4) {
    weeks.push(Array.from({ length: 7 }, (_, i) => addDaysISO(cursor, i)));
    cursor = addDaysISO(cursor, 7);
    if (weeks.length >= 6) break;
  }
  return weeks;
}

export function weekNumber(s: ISODate): number {
  return getISOWeek(fromISO(s));
}

/** Lista de fechas de `from` a `to`, ambas incluidas. */
export function dateRange(from: ISODate, to: ISODate): ISODate[] {
  const out: ISODate[] = [];
  for (let d = from; d <= to; d = addDaysISO(d, 1)) out.push(d);
  return out;
}

/** Formatea con patrones de date-fns en español. */
export function fmtDate(s: ISODate | Date, pattern = 'd MMM yyyy'): string {
  const d = typeof s === 'string' ? fromISO(s) : s;
  return format(d, pattern, { locale: LOCALE });
}

/** «lunes, 7 de diciembre de 2026» */
export function fmtLong(s: ISODate): string {
  return fmtDate(s, "EEEE, d 'de' MMMM 'de' yyyy");
}

/** «lun, 7 dic» (añade el año si no es el actual). */
export function fmtShort(s: ISODate, today: ISODate = todayISO()): string {
  return fmtDate(s, s.slice(0, 4) === today.slice(0, 4) ? 'EEE, d MMM' : 'EEE, d MMM yyyy');
}

/** «07/12/2026» */
export function fmtNumeric(s: ISODate): string {
  return fmtDate(s, 'dd/MM/yyyy');
}

export function capitalize(s: string): string {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

/** «Hoy», «Mañana», «Ayer», «en 3 días», «hace 2 días». */
export function relativeDay(s: ISODate, today: ISODate = todayISO()): string {
  const n = diffDays(s, today);
  if (n === 0) return 'Hoy';
  if (n === 1) return 'Mañana';
  if (n === -1) return 'Ayer';
  if (n > 1) return `en ${n} días`;
  return `hace ${-n} días`;
}

/** Etiqueta amigable: «Hoy», «Mañana», «lun, 7 dic»… */
export function friendlyDate(s: ISODate, today: ISODate = todayISO()): string {
  const n = diffDays(s, today);
  if (n === 0) return 'Hoy';
  if (n === 1) return 'Mañana';
  if (n === -1) return 'Ayer';
  return fmtShort(s, today);
}

/** «Faltan 3 días», «Es hoy», «Fue hace 2 días». */
export function countdownLabel(s: ISODate, today: ISODate = todayISO()): string {
  const n = diffDays(s, today);
  if (n === 0) return 'Es hoy';
  if (n === 1) return 'Falta 1 día';
  if (n > 1) return `Faltan ${n} días`;
  if (n === -1) return 'Fue ayer';
  return `Fue hace ${-n} días`;
}

export function timeToMin(t: HHMM): number {
  const [h, m] = t.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

export function minToTime(min: number): HHMM {
  const m = Math.max(0, Math.min(24 * 60 - 1, Math.round(min)));
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

export function isHHMM(s: unknown): s is HHMM {
  return typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
}

/** «1 h 30 min», «45 min», «2 h». */
export function fmtDuration(min: number): string {
  const m = Math.max(0, Math.round(min));
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (h === 0) return `${r} min`;
  if (r === 0) return `${h} h`;
  return `${h} h ${r} min`;
}

/** Milisegundos de la fecha/hora local. Sin hora se usa `fallback`. */
export function dateTimeToMs(date: ISODate, time: HHMM | null, fallback: HHMM = '09:00'): number {
  const d = fromISO(date);
  const min = timeToMin(time ?? fallback);
  d.setHours(Math.floor(min / 60), min % 60, 0, 0);
  return d.getTime();
}

/** `YYYY-MM-DDTHH:mm` local → milisegundos. */
export function localDateTimeToMs(s: string): number {
  const [date, time] = s.split('T');
  return dateTimeToMs(date, isHHMM(time) ? time : '09:00');
}

export function msToLocalDateTime(ms: number): string {
  return format(new Date(ms), "yyyy-MM-dd'T'HH:mm");
}

export function nowHHMM(): HHMM {
  return format(new Date(), 'HH:mm');
}
