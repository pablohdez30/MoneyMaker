/** Piezas comunes de las vistas del calendario: contexto, estilos y cálculos. */
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useState,
  type CSSProperties,
  type RefObject,
} from 'react';
import {
  BookOpen,
  CalendarDays,
  FileText,
  GraduationCap,
  ListTodo,
  Presentation,
  Send,
  Shapes,
  User,
  type LucideIcon,
} from 'lucide-react';
import type { CalEntry, EntryType } from '@/lib/calendar';
import { timeToMin, todayISO } from '@/lib/dates';
import type { CalendarView, HHMM, ISODate } from '@/types';

export const VIEWS: { id: CalendarView; label: string }[] = [
  { id: 'day', label: 'Día' },
  { id: 'week', label: 'Semana' },
  { id: 'month', label: 'Mes' },
  { id: 'year', label: 'Año' },
  { id: 'agenda', label: 'Agenda' },
];

export function isCalendarView(v: unknown): v is CalendarView {
  return typeof v === 'string' && VIEWS.some((x) => x.id === v);
}

export const TYPE_ICON: Record<EntryType, LucideIcon> = {
  exam: GraduationCap,
  task: ListTodo,
  assignment: FileText,
  delivery: Send,
  class: Presentation,
  study: BookOpen,
  personal: User,
  event: CalendarDays,
  other: Shapes,
};

/** Altura de una hora en la rejilla horaria (px). */
export const HOUR_H = 48;
/** Ajuste al arrastrar (minutos). */
export const SNAP_MIN = 15;

/* ───────────── Contexto ───────────── */

export interface DropTarget {
  kind: 'day' | 'allday' | 'time';
  date: ISODate;
  /** Minutos desde medianoche (solo en la rejilla horaria). */
  minutes: number | null;
}

export interface CreateRequest {
  date: ISODate;
  start: HHMM | null;
}

export interface CalContextValue {
  today: ISODate;
  /** Pantalla estrecha (móvil): celdas compactas y menos texto. */
  compact: boolean;
  openEntry: (entry: CalEntry, el: HTMLElement) => void;
  /** Abre el menú «¿qué quieres añadir?». Con `anchor` null se ancla al hueco marcado en la rejilla. */
  requestCreate: (req: CreateRequest, anchor: HTMLElement | null) => void;
  createReq: CreateRequest | null;
  /** Ref del hueco marcado en la rejilla horaria (ancla del menú de creación). */
  slotAnchor: (el: HTMLElement | null) => void;
  goToDay: (date: ISODate) => void;
  goToMonth: (date: ISODate) => void;
  dragging: CalEntry | null;
  drop: DropTarget | null;
}

export const CalContext = createContext<CalContextValue | null>(null);

export function useCal(): CalContextValue {
  const ctx = useContext(CalContext);
  if (!ctx) throw new Error('useCal fuera de CalendarPage');
  return ctx;
}

/* ───────────── Aspecto de las entradas ───────────── */

/** Fondo suave con el color de la entrada y una banda lateral. */
export function chipStyle(entry: CalEntry): CSSProperties {
  const strength = entry.type === 'exam' ? 26 : entry.type === 'class' ? 10 : 17;
  return {
    backgroundColor: `color-mix(in srgb, ${entry.color} ${strength}%, var(--surface))`,
    boxShadow: `inset 3px 0 0 ${entry.color}`,
    color: 'var(--text)',
  };
}

export function timeLabel(entry: CalEntry): string {
  if (entry.allDay || !entry.start) return 'Todo el día';
  return entry.end && entry.end !== entry.start ? `${entry.start} – ${entry.end}` : entry.start;
}

/** Duración en minutos de una entrada con hora (mínimo 15). */
export function entryDuration(entry: CalEntry, fallback = 60): number {
  if (!entry.start || !entry.end) return fallback;
  return Math.max(15, timeToMin(entry.end) - timeToMin(entry.start));
}

/* ───────────── Solapamientos en la rejilla horaria ───────────── */

export interface Positioned {
  entry: CalEntry;
  top: number;
  height: number;
  col: number;
  cols: number;
}

/**
 * Coloca las entradas con hora de un día: las que se solapan se reparten en
 * columnas del mismo ancho.
 */
export function layoutDay(entries: CalEntry[], startMin: number, endMin: number, hourH = HOUR_H, minHeight = 22): Positioned[] {
  const minDur = (minHeight / hourH) * 60;
  const totalH = ((endMin - startMin) / 60) * hourH;
  const items = entries
    .filter((e) => !e.allDay && e.start)
    .map((e) => {
      const s = timeToMin(e.start as HHMM);
      const rawEnd = e.end ? timeToMin(e.end) : s + 60;
      return { entry: e, s, ve: Math.max(rawEnd, s + minDur), col: 0 };
    })
    .sort((a, b) => a.s - b.s || b.ve - a.ve);

  const out: Positioned[] = [];
  let cluster: typeof items = [];
  let clusterEnd = -1;
  const flush = () => {
    const colEnds: number[] = [];
    for (const it of cluster) {
      let c = colEnds.findIndex((end) => end <= it.s);
      if (c === -1) {
        c = colEnds.length;
        colEnds.push(it.ve);
      } else {
        colEnds[c] = it.ve;
      }
      it.col = c;
    }
    for (const it of cluster) {
      const height = ((it.ve - it.s) / 60) * hourH;
      let top = ((it.s - startMin) / 60) * hourH;
      if (top + height > totalH) top = Math.max(0, totalH - height);
      out.push({ entry: it.entry, top: Math.max(0, top), height, col: it.col, cols: colEnds.length });
    }
    cluster = [];
  };
  for (const it of items) {
    if (cluster.length > 0 && it.s >= clusterEnd) flush();
    cluster.push(it);
    clusterEnd = Math.max(clusterEnd, it.ve);
  }
  if (cluster.length > 0) flush();
  return out;
}

/** Horas visibles: las de los ajustes, ampliadas si alguna entrada queda fuera. */
export function hourRange(entries: CalEntry[], dayStartHour: number, dayEndHour: number): { startHour: number; endHour: number } {
  let startHour = Math.max(0, Math.min(23, Math.floor(dayStartHour)));
  let endHour = Math.max(startHour + 1, Math.min(24, Math.ceil(dayEndHour)));
  for (const e of entries) {
    if (e.allDay || !e.start) continue;
    const s = timeToMin(e.start);
    const en = e.end ? Math.max(timeToMin(e.end), s + 15) : s + 60;
    startHour = Math.min(startHour, Math.floor(s / 60));
    endHour = Math.max(endHour, Math.min(24, Math.ceil(en / 60)));
  }
  return { startHour, endHour };
}

/* ───────────── Hooks ───────────── */

export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => (typeof window !== 'undefined' ? window.matchMedia(query).matches : false));
  useEffect(() => {
    const mq = window.matchMedia(query);
    const onChange = () => setMatches(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [query]);
  return matches;
}

/** Fecha de hoy; se actualiza sola al cambiar de día. */
export function useToday(): ISODate {
  const [today, setToday] = useState(todayISO);
  useEffect(() => {
    const check = () => setToday((prev) => (prev === todayISO() ? prev : todayISO()));
    const id = setInterval(check, 30_000);
    document.addEventListener('visibilitychange', check);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', check);
    };
  }, []);
  return today;
}

/** Minutos transcurridos del día actual (para la línea de «ahora»). */
export function useNowMinutes(): number {
  const read = () => {
    const d = new Date();
    return d.getHours() * 60 + d.getMinutes();
  };
  const [now, setNow] = useState(read);
  useEffect(() => {
    const id = setInterval(() => setNow(read()), 30_000);
    return () => clearInterval(id);
  }, []);
  return now;
}

/**
 * Altura disponible desde el elemento hasta el final de la pantalla (descontando
 * el relleno inferior de la página), para que la rejilla tenga su propio scroll.
 */
export function useAvailableHeight(ref: RefObject<HTMLElement | null>, min = 380): number {
  const [height, setHeight] = useState(600);
  useLayoutEffect(() => {
    const measure = () => {
      const el = ref.current;
      if (!el) return;
      const main = el.closest('main');
      const pad = main ? parseFloat(getComputedStyle(main).paddingBottom) || 0 : 24;
      const top = el.getBoundingClientRect().top + window.scrollY;
      const next = Math.max(min, Math.floor(window.innerHeight - top - pad));
      setHeight((prev) => (Math.abs(prev - next) < 1 ? prev : next));
    };
    measure();
    window.addEventListener('resize', measure);
    window.addEventListener('orientationchange', measure);
    return () => {
      window.removeEventListener('resize', measure);
      window.removeEventListener('orientationchange', measure);
    };
  });
  return height;
}

/* ───────────── Preferencia local: mostrar completadas ───────────── */

const SHOW_DONE_KEY = 'aula.calendar.showDone';

export function readShowDone(): boolean {
  try {
    return localStorage.getItem(SHOW_DONE_KEY) !== '0';
  } catch {
    return true;
  }
}

export function writeShowDone(value: boolean): void {
  try {
    localStorage.setItem(SHOW_DONE_KEY, value ? '1' : '0');
  } catch {
    /* sin almacenamiento local: la preferencia dura lo que dure la pantalla */
  }
}
