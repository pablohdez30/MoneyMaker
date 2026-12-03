/**
 * Calendario: vistas de día, semana, mes, año y agenda sobre todo lo que tiene
 * fecha en la app. No guarda copias: abrir o arrastrar una entrada modifica el
 * registro original (tarea, examen, evento o sesión de estudio).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import {
  ArrowRight,
  BookOpen,
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  Clock,
  GraduationCap,
  ListFilter,
  ListTodo,
  MapPin,
  Plus,
  User,
} from 'lucide-react';
import {
  Button,
  Card,
  Checkbox,
  IconButton,
  MiniMonth,
  Page,
  Popover,
  Segmented,
  SubjectAvatar,
  cx,
} from '@/components/ui';
import { ENTRY_TYPES, getEntries, groupByDate, type CalEntry, type EntryType } from '@/lib/calendar';
import {
  addDaysISO,
  addMonthsISO,
  capitalize,
  countdownLabel,
  fmtDate,
  fmtShort,
  isISODate,
  minToTime,
  monthStartISO,
  timeToMin,
  weekDays,
  weekNumber,
  weekStartISO,
} from '@/lib/dates';
import { deleteEvent, moveEntry, saveEvent, saveExam, saveSession, saveTask, updateSettings } from '@/state/actions';
import { getData, useData } from '@/state/store';
import { openEditor, toast } from '@/state/ui';
import type { CalendarView, ISODate } from '@/types';
import { AgendaView } from './AgendaView';
import { EntryPreview } from './EntryChip';
import { MonthView } from './MonthView';
import { TimeGrid } from './TimeGrid';
import { YearView } from './YearView';
import {
  CalContext,
  SNAP_MIN,
  VIEWS,
  isCalendarView,
  readShowDone,
  timeLabel,
  useAvailableHeight,
  useMediaQuery,
  useToday,
  writeShowDone,
  type CalContextValue,
  type CreateRequest,
  type DropTarget,
} from './shared';

/* ───────────── utilidades ───────────── */

function periodTitle(view: CalendarView, date: ISODate, today: ISODate, compact: boolean): string {
  const sameYear = date.slice(0, 4) === today.slice(0, 4);
  switch (view) {
    case 'day':
      if (compact) return capitalize(fmtDate(date, sameYear ? 'EEE, d MMM' : 'EEE, d MMM yyyy'));
      return capitalize(fmtDate(date, sameYear ? "EEEE, d 'de' MMMM" : "EEEE, d 'de' MMMM 'de' yyyy"));
    case 'week': {
      const start = weekStartISO(date);
      const end = addDaysISO(start, 6);
      const left = fmtDate(start, start.slice(0, 7) === end.slice(0, 7) ? 'd' : start.slice(0, 4) === end.slice(0, 4) ? 'd MMM' : 'd MMM yyyy');
      return `${left} – ${fmtDate(end, 'd MMM yyyy')}`;
    }
    case 'month':
      return capitalize(fmtDate(date, "MMMM 'de' yyyy"));
    case 'year':
      return date.slice(0, 4);
    default:
      return `Desde el ${fmtDate(date, sameYear ? "d 'de' MMMM" : "d 'de' MMMM 'de' yyyy")}`;
  }
}

function sameDrop(a: DropTarget | null, b: DropTarget | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.kind === b.kind && a.date === b.date && a.minutes === b.minutes;
}

/**
 * Guarda el estado del registro antes de moverlo. Devuelve una función que,
 * llamada justo después de mover, entrega la acción de «Deshacer».
 */
function captureUndo(entry: CalEntry): (() => () => void) | null {
  const d = getData();
  if (entry.source === 'task') {
    const task = d.tasks.find((t) => t.id === entry.refId);
    return task ? () => () => saveTask(task) : null;
  }
  if (entry.source === 'exam') {
    const exam = d.exams.find((e) => e.id === entry.refId);
    return exam ? () => () => saveExam(exam) : null;
  }
  if (entry.source === 'session') {
    const session = d.sessions.find((s) => s.id === entry.refId);
    return session ? () => () => saveSession(session) : null;
  }
  if (entry.source === 'event') {
    const event = d.events.find((e) => e.id === entry.refId);
    if (!event) return null;
    const before = new Set(d.events.map((e) => e.id));
    return () => {
      // Mover una repetición crea un evento suelto: al deshacer hay que quitarlo.
      const created = getData()
        .events.filter((e) => !before.has(e.id))
        .map((e) => e.id);
      return () => {
        for (const id of created) deleteEvent(id);
        saveEvent(event);
      };
    };
  }
  return null;
}

const CREATE_OPTIONS = [
  { kind: 'event', label: 'Evento', hint: 'Clase, actividad o cita', icon: CalendarPlus },
  { kind: 'exam', label: 'Examen', hint: 'Con temario y nota', icon: GraduationCap },
  { kind: 'task', label: 'Tarea', hint: 'Tarea, trabajo o entrega', icon: ListTodo },
  { kind: 'session', label: 'Sesión de estudio', hint: 'Bloque de estudio o repaso', icon: BookOpen },
] as const;

function createEntry(kind: (typeof CREATE_OPTIONS)[number]['kind'], req: CreateRequest): void {
  const { date, start } = req;
  switch (kind) {
    case 'event':
      openEditor({
        kind: 'event',
        defaults: start
          ? { date, allDay: false, startTime: start, endTime: minToTime(Math.min(24 * 60 - 1, timeToMin(start) + 60)) }
          : { date, allDay: true },
      });
      break;
    case 'exam':
      openEditor({ kind: 'exam', defaults: { date, time: start } });
      break;
    case 'task':
      openEditor({ kind: 'task', defaults: { dueDate: date, dueTime: start } });
      break;
    case 'session':
      openEditor({ kind: 'session', defaults: { date, startTime: start } });
      break;
  }
}

/* ───────────── página ───────────── */

export default function CalendarPage() {
  const data = useData();
  const cal = data.settings.calendar;
  const today = useToday();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const compact = !useMediaQuery('(min-width: 640px)');
  const wide = useMediaQuery('(min-width: 1024px)');

  // La URL es la fuente de verdad de la vista y la fecha (?vista=…&fecha=…).
  const pv = params.get('vista');
  const pd = params.get('fecha');
  const view: CalendarView = isCalendarView(pv) ? pv : cal.defaultView;
  const date: ISODate = isISODate(pd) ? pd : today;

  const go = useCallback(
    (next: { view?: CalendarView; date?: ISODate }) => {
      setParams(
        (prev) => {
          const p = new URLSearchParams(prev);
          p.set('vista', next.view ?? view);
          p.set('fecha', next.date ?? date);
          return p;
        },
        { replace: true },
      );
    },
    [setParams, view, date],
  );

  const [showDone, setShowDone] = useState(readShowDone);
  const [agendaWeeks, setAgendaWeeks] = useState(4);
  useEffect(() => setAgendaWeeks(4), [date, view]);

  /* Entradas del periodo visible */
  const [from, to] = useMemo<[ISODate, ISODate]>(() => {
    switch (view) {
      case 'day':
        return [date, date];
      case 'week': {
        const start = weekStartISO(date);
        return [start, addDaysISO(start, 6)];
      }
      case 'month': {
        const start = weekStartISO(monthStartISO(date));
        return [start, addDaysISO(start, 41)];
      }
      case 'year':
        return [`${date.slice(0, 4)}-01-01`, `${date.slice(0, 4)}-12-31`];
      default:
        return [date, addDaysISO(date, agendaWeeks * 7 - 1)];
    }
  }, [view, date, agendaWeeks]);

  const hiddenKey = cal.hiddenTypes.join(',');
  const entries = useMemo(() => {
    const list = getEntries(data, from, to, { hiddenTypes: cal.hiddenTypes, includeDone: showDone });
    return showDone ? list : list.filter((e) => !e.done);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.courses, data.subjects, data.tasks, data.events, data.exams, data.sessions, from, to, hiddenKey, showDone]);
  const byDate = useMemo(() => groupByDate(entries), [entries]);

  const days = useMemo(() => {
    if (view === 'day') return [date];
    const all = weekDays(date);
    return cal.showWeekends ? all : all.slice(0, 5);
  }, [view, date, cal.showWeekends]);

  /* Menú «añadir» y ficha de clase */
  const [createReq, setCreateReq] = useState<CreateRequest | null>(null);
  const createAnchor = useRef<HTMLElement | null>(null);
  const [classEntry, setClassEntry] = useState<CalEntry | null>(null);
  const classAnchor = useRef<HTMLElement | null>(null);
  const [filterOpen, setFilterOpen] = useState(false);
  const filterAnchor = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    setCreateReq(null);
    setClassEntry(null);
  }, [view, date]);

  const requestCreate = useCallback((req: CreateRequest, anchor: HTMLElement | null) => {
    if (anchor) createAnchor.current = anchor;
    setClassEntry(null);
    setCreateReq(req);
  }, []);
  const slotAnchor = useCallback((el: HTMLElement | null) => {
    if (el) createAnchor.current = el;
  }, []);

  const openEntry = useCallback((entry: CalEntry, el: HTMLElement) => {
    setCreateReq(null);
    switch (entry.source) {
      case 'event':
        openEditor({ kind: 'event', id: entry.refId, occurrenceDate: entry.date });
        break;
      case 'task':
        openEditor({ kind: 'task', id: entry.refId });
        break;
      case 'exam':
        openEditor({ kind: 'exam', id: entry.refId });
        break;
      case 'session':
        openEditor({ kind: 'session', id: entry.refId });
        break;
      case 'class':
        classAnchor.current = el;
        setClassEntry(entry);
        break;
    }
  }, []);

  /* Arrastrar y soltar */
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 300, tolerance: 8 } }),
  );
  const [dragging, setDragging] = useState<CalEntry | null>(null);
  const [drop, setDrop] = useState<DropTarget | null>(null);
  const pointer = useRef({ x: 0, y: 0 });
  const grabDy = useRef(0);

  /** Zona de destino bajo el puntero (día del mes, fila «todo el día» o franja horaria). */
  const hitTest = useCallback((): DropTarget | null => {
    const { x, y } = pointer.current;
    for (const el of document.elementsFromPoint(x, y)) {
      const target = el.closest<HTMLElement>('[data-cal-drop]');
      if (!target) continue;
      const kind = target.dataset.calDrop;
      const d = target.dataset.date;
      if (!d || (kind !== 'day' && kind !== 'allday' && kind !== 'time')) continue;
      if (kind !== 'time') return { kind, date: d, minutes: null };
      const rect = target.getBoundingClientRect();
      const startMin = Number(target.dataset.startMin);
      const endMin = Number(target.dataset.endMin);
      const hourH = Number(target.dataset.hourH) || 48;
      // La hora la marca el borde superior de la ficha arrastrada, no el dedo.
      const raw = startMin + ((y - grabDy.current - rect.top) / hourH) * 60;
      const snapped = Math.round(raw / SNAP_MIN) * SNAP_MIN;
      const last = Math.min(endMin, 24 * 60) - SNAP_MIN;
      return { kind, date: d, minutes: Math.max(startMin, Math.min(snapped, last)) };
    }
    return null;
  }, []);

  const refreshDrop = useCallback(() => {
    const next = hitTest();
    setDrop((prev) => (sameDrop(prev, next) ? prev : next));
  }, [hitTest]);

  const track = useCallback(
    (e: MouseEvent | TouchEvent) => {
      const p = 'touches' in e ? (e.touches[0] ?? e.changedTouches[0]) : e;
      if (!p) return;
      pointer.current = { x: p.clientX, y: p.clientY };
      refreshDrop();
    },
    [refreshDrop],
  );

  const stopTracking = useCallback(() => {
    window.removeEventListener('mousemove', track, true);
    window.removeEventListener('touchmove', track, true);
  }, [track]);
  useEffect(() => stopTracking, [stopTracking]);

  const onDragStart = (event: DragStartEvent) => {
    const entry = event.active.data.current?.entry as CalEntry | undefined;
    if (!entry) return;
    const ev = event.activatorEvent as MouseEvent | TouchEvent;
    const p = 'touches' in ev ? ev.touches[0] : ev;
    const node = (ev.target as HTMLElement | null)?.closest('button');
    if (p) {
      pointer.current = { x: p.clientX, y: p.clientY };
      grabDy.current = node ? Math.max(0, p.clientY - node.getBoundingClientRect().top) : 0;
    }
    setCreateReq(null);
    setClassEntry(null);
    setDragging(entry);
    window.addEventListener('mousemove', track, true);
    window.addEventListener('touchmove', track, { capture: true, passive: true });
  };

  const endDrag = () => {
    stopTracking();
    setDragging(null);
    setDrop(null);
  };

  const applyMove = (entry: CalEntry, target: DropTarget) => {
    const undo = captureUndo(entry);
    let moved = false;
    let time: string | null = entry.start;
    if (target.kind === 'day') {
      if (target.date === entry.date) return;
      moved = moveEntry(entry, target.date);
    } else if (target.kind === 'allday') {
      if (target.date === entry.date && (entry.allDay || !entry.start)) return;
      moved = moveEntry(entry, target.date, null);
      time = null;
    } else {
      const start = minToTime(target.minutes ?? 0);
      if (target.date === entry.date && entry.start === start) return;
      moved = moveEntry(entry, target.date, start);
      time = start;
    }
    if (!moved) {
      toast('Esta entrada no se puede mover.', { type: 'warning' });
      return;
    }
    const undoAction = undo?.();
    const when = `${fmtShort(target.date)}${time ? ` · ${time}` : ''}`;
    const note = entry.source === 'event' && entry.recurring ? ' (solo esta repetición)' : '';
    toast(`«${entry.title}» pasa al ${when}${note}`, {
      type: 'success',
      action: undoAction ? { label: 'Deshacer', onClick: undoAction } : undefined,
    });
  };

  const onDragEnd = (event: DragEndEvent) => {
    const entry = event.active.data.current?.entry as CalEntry | undefined;
    const target = hitTest();
    endDrag();
    if (entry && target) applyMove(entry, target);
  };

  /* Navegación */
  const shift = (dir: 1 | -1) => {
    switch (view) {
      case 'day':
        go({ date: addDaysISO(date, dir) });
        break;
      case 'month':
        go({ date: addMonthsISO(date, dir) });
        break;
      case 'year':
        go({ date: addMonthsISO(date, 12 * dir) });
        break;
      default:
        go({ date: addDaysISO(date, 7 * dir) });
    }
  };
  const unit = { day: 'Día', week: 'Semana', month: 'Mes', year: 'Año', agenda: 'Semana' }[view];
  const isCurrent = today >= from && today <= to && (view !== 'agenda' || date === today);

  /* Filtros */
  const hidden = new Set(cal.hiddenTypes);
  const setHidden = (next: string[]) => updateSettings((s) => ({ ...s, calendar: { ...s.calendar, hiddenTypes: next } }));
  const toggleType = (id: EntryType, visible: boolean) => {
    const next = new Set(hidden);
    if (visible) next.delete(id);
    else next.add(id);
    setHidden(ENTRY_TYPES.map((t) => t.id as string).filter((t) => next.has(t)));
  };
  const hiddenCount = ENTRY_TYPES.filter((t) => hidden.has(t.id)).length + (showDone ? 0 : 1);

  /* Día: minimés lateral en pantallas anchas */
  const sideMarks = useMemo(() => {
    if (view !== 'day' || !wide) return undefined;
    const start = weekStartISO(monthStartISO(date));
    const map = new Map<ISODate, string[]>();
    const list = getEntries(data, start, addDaysISO(start, 41), {
      hiddenTypes: [...cal.hiddenTypes, 'class', 'study'],
      includeDone: showDone,
    });
    for (const e of list) {
      if (e.recurring || (!showDone && e.done)) continue;
      const colors = map.get(e.date) ?? [];
      if (colors.length < 3 && !colors.includes(e.color)) colors.push(e.color);
      map.set(e.date, colors);
    }
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, wide, date.slice(0, 7), data.courses, data.subjects, data.tasks, data.events, data.exams, hiddenKey, showDone]);

  const nextExams = useMemo(
    () =>
      view === 'day' && wide
        ? data.exams
            .filter((e) => e.date >= today)
            .sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '').localeCompare(b.time ?? ''))
            .slice(0, 4)
        : [],
    [view, wide, data.exams, today],
  );

  const bodyRef = useRef<HTMLDivElement>(null);
  const height = useAvailableHeight(bodyRef, 420);

  const ctx = useMemo<CalContextValue>(
    () => ({
      today,
      compact,
      openEntry,
      requestCreate,
      createReq,
      slotAnchor,
      goToDay: (d) => go({ view: 'day', date: d }),
      goToMonth: (d) => go({ view: 'month', date: d }),
      dragging,
      drop,
    }),
    [today, compact, openEntry, requestCreate, createReq, slotAnchor, go, dragging, drop],
  );

  const subjectOf = (id: string | null) => (id ? data.subjects.find((s) => s.id === id) : undefined);
  const classSubject = classEntry ? subjectOf(classEntry.refId) : undefined;

  const toolbar = (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2.5">
      <div className="flex min-w-0 flex-1 items-center gap-0.5">
        <IconButton label={`${unit} anterior`} onClick={() => shift(-1)}>
          <ChevronLeft className="size-5" />
        </IconButton>
        <IconButton label={`${unit} siguiente`} onClick={() => shift(1)}>
          <ChevronRight className="size-5" />
        </IconButton>
        <h2 className="ml-1.5 min-w-0 truncate text-base font-semibold text-ink sm:text-lg" aria-live="polite">
          {periodTitle(view, date, today, compact)}
          {view === 'week' && cal.showWeekNumbers && <span className="ml-2 text-sm font-normal text-muted">Semana {weekNumber(date)}</span>}
        </h2>
        <Button className="ml-auto sm:ml-3" size={compact ? 'md' : 'sm'} disabled={isCurrent && date === today} onClick={() => go({ date: today })}>
          Hoy
        </Button>
      </div>
      <div className="flex w-full items-center gap-2 sm:w-auto">
        <Segmented
          ariaLabel="Vista del calendario"
          className="min-w-0 flex-1 sm:flex-none"
          block={compact}
          value={view}
          onChange={(v) => go({ view: v })}
          options={VIEWS.map((v) => ({ value: v.id, label: v.label }))}
        />
        <span ref={filterAnchor} className="relative inline-flex shrink-0">
          <IconButton label="Filtrar por tipo" variant="secondary" active={filterOpen} aria-expanded={filterOpen} onClick={() => setFilterOpen((o) => !o)}>
            <ListFilter className="size-[18px]" />
          </IconButton>
          {hiddenCount > 0 && (
            <span className="tabular pointer-events-none absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 text-[10px] font-bold text-accent-fg">
              {hiddenCount}
            </span>
          )}
        </span>
      </div>
    </div>
  );

  return (
    <Page
      title="Calendario"
      width="wide"
      className="pb-[calc(var(--safe-bottom)+4.75rem)]! md:pb-6!"
      toolbar={toolbar}
      actions={
        <Button
          variant="primary"
          aria-label="Añadir al calendario"
          icon={<Plus className="size-[18px]" />}
          onClick={(e) => requestCreate({ date, start: null }, e.currentTarget)}
        >
          <span className="hidden sm:inline">Añadir</span>
        </Button>
      }
    >
      <CalContext.Provider value={ctx}>
        <DndContext sensors={sensors} onDragStart={onDragStart} onDragMove={refreshDrop} onDragEnd={onDragEnd} onDragCancel={endDrag}>
          <div ref={bodyRef} className={cx(dragging && 'cursor-grabbing')}>
            {(view === 'day' || view === 'week') && (
              <div className="flex gap-4">
                <div className="min-w-0 flex-1">
                  <TimeGrid
                    days={days}
                    byDate={byDate}
                    dayStartHour={cal.dayStartHour}
                    dayEndHour={cal.dayEndHour}
                    height={height}
                    showWeekNumber={cal.showWeekNumbers}
                    focusDate={date}
                  />
                </div>
                {view === 'day' && wide && (
                  <aside className="w-[280px] shrink-0 space-y-4">
                    <Card padded={false} className="p-3">
                      <div className="mb-1 flex items-center justify-between">
                        <IconButton label="Mes anterior" size="sm" onClick={() => go({ date: addMonthsISO(date, -1) })}>
                          <ChevronLeft className="size-4" />
                        </IconButton>
                        <button
                          type="button"
                          onClick={() => go({ view: 'month' })}
                          className="rounded-lg px-2 py-1 text-sm font-semibold text-ink hover:bg-surface-2"
                          title="Ver el mes"
                        >
                          {capitalize(fmtDate(date, 'MMMM yyyy'))}
                        </button>
                        <IconButton label="Mes siguiente" size="sm" onClick={() => go({ date: addMonthsISO(date, 1) })}>
                          <ChevronRight className="size-4" />
                        </IconButton>
                      </div>
                      <MiniMonth month={date} selected={date} onSelect={(d) => go({ date: d })} marks={sideMarks} />
                    </Card>
                    {nextExams.length > 0 && (
                      <Card padded={false} className="p-3">
                        <h3 className="mb-1.5 px-1 text-xs font-semibold uppercase tracking-wide text-faint">Próximos exámenes</h3>
                        <ul>
                          {nextExams.map((exam) => {
                            const subject = subjectOf(exam.subjectId);
                            return (
                              <li key={exam.id}>
                                <button
                                  type="button"
                                  onClick={() => go({ date: exam.date })}
                                  className="flex w-full items-center gap-2.5 rounded-lg px-1 py-1.5 text-left hover:bg-surface-2"
                                >
                                  <span className="h-8 w-1 shrink-0 rounded-full" style={{ backgroundColor: subject?.color ?? 'var(--danger)' }} aria-hidden />
                                  <span className="min-w-0 flex-1">
                                    <span className="block truncate text-[13px] font-medium text-ink">{exam.title || subject?.name || 'Examen'}</span>
                                    <span className="block truncate text-xs text-muted">
                                      {capitalize(fmtShort(exam.date, today))} · {countdownLabel(exam.date, today)}
                                    </span>
                                  </span>
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      </Card>
                    )}
                  </aside>
                )}
              </div>
            )}
            {view === 'month' && (
              <MonthView
                date={date}
                byDate={byDate}
                height={height}
                showWeekends={cal.showWeekends}
                showWeekNumbers={cal.showWeekNumbers}
                onSelect={(d) => go({ date: d })}
              />
            )}
            {view === 'year' && <YearView date={date} entries={entries} />}
            {view === 'agenda' && <AgendaView from={date} weeks={agendaWeeks} byDate={byDate} onMore={() => setAgendaWeeks((w) => w + 4)} />}
          </div>
          {createPortal(
            <DragOverlay dropAnimation={null} zIndex={75}>
              {dragging ? <EntryPreview entry={dragging} /> : null}
            </DragOverlay>,
            document.body,
          )}
        </DndContext>
      </CalContext.Provider>

      {/* ¿Qué quieres añadir? */}
      <Popover anchor={createAnchor} open={!!createReq} onClose={() => setCreateReq(null)} className="w-64 p-1.5">
        {createReq && (
          <div role="menu" aria-label="Añadir al calendario">
            <p className="px-2.5 pb-1.5 pt-1 text-xs font-medium text-muted">
              {capitalize(fmtDate(createReq.date, "EEEE, d 'de' MMMM"))}
              {createReq.start && <span className="tabular"> · {createReq.start}</span>}
            </p>
            {CREATE_OPTIONS.map((opt) => (
              <button
                key={opt.kind}
                type="button"
                role="menuitem"
                onClick={() => {
                  const req = createReq;
                  setCreateReq(null);
                  createEntry(opt.kind, req);
                }}
                className="flex min-h-11 w-full items-center gap-3 rounded-lg px-2.5 py-1.5 text-left transition hover:bg-surface-2"
              >
                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-accent/10 text-accent">
                  <opt.icon className="size-4" />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-ink">{opt.label}</span>
                  <span className="block truncate text-xs text-muted">{opt.hint}</span>
                </span>
              </button>
            ))}
          </div>
        )}
      </Popover>

      {/* Ficha de una clase del horario */}
      <Popover anchor={classAnchor} open={!!classEntry} onClose={() => setClassEntry(null)} className="w-72 p-3.5">
        {classEntry && (
          <div>
            <div className="flex items-center gap-3">
              <SubjectAvatar color={classEntry.color} icon={classSubject?.icon ?? 'BookOpen'} />
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-ink">{classEntry.title}</p>
                <p className="text-xs text-muted">Clase del horario</p>
              </div>
            </div>
            <dl className="mt-3 space-y-1.5 text-[13px] text-ink">
              <div className="flex items-center gap-2">
                <Clock className="size-3.5 shrink-0 text-faint" aria-hidden />
                <dd className="min-w-0 truncate">
                  {capitalize(fmtDate(classEntry.date, "EEEE, d 'de' MMMM"))} · <span className="tabular">{timeLabel(classEntry)}</span>
                </dd>
              </div>
              {classEntry.location && (
                <div className="flex items-center gap-2">
                  <MapPin className="size-3.5 shrink-0 text-faint" aria-hidden />
                  <dd className="min-w-0 truncate">{classEntry.location}</dd>
                </div>
              )}
              {classSubject?.teacher && (
                <div className="flex items-center gap-2">
                  <User className="size-3.5 shrink-0 text-faint" aria-hidden />
                  <dd className="min-w-0 truncate">{classSubject.teacher}</dd>
                </div>
              )}
            </dl>
            <p className="mt-2.5 text-xs text-muted">Las clases se cambian desde el horario de la asignatura.</p>
            <Button
              className="mt-3"
              variant="soft"
              size="sm"
              block
              onClick={() => {
                const id = classEntry.refId;
                setClassEntry(null);
                navigate(`/asignaturas/${id}?tab=horario`);
              }}
            >
              Ver el horario de la asignatura
              <ArrowRight className="size-4" />
            </Button>
          </div>
        )}
      </Popover>

      {/* Filtros */}
      <Popover anchor={filterAnchor} open={filterOpen} onClose={() => setFilterOpen(false)} align="end" className="w-64 p-3">
        <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-faint">Qué se muestra</p>
        <div>
          {ENTRY_TYPES.map((t) => (
            <div key={t.id} className="flex min-h-10 items-center sm:min-h-8">
              <Checkbox checked={!hidden.has(t.id)} onChange={(on) => toggleType(t.id, on)}>
                <span className="inline-flex items-center gap-2">
                  <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: t.color }} aria-hidden />
                  {t.plural}
                </span>
              </Checkbox>
            </div>
          ))}
        </div>
        <div className="mt-2 border-t border-line pt-2">
          <div className="flex min-h-10 items-center sm:min-h-8">
            <Checkbox
              checked={showDone}
              onChange={(on) => {
                setShowDone(on);
                writeShowDone(on);
              }}
            >
              Tareas y sesiones completadas
            </Checkbox>
          </div>
          <div className="flex min-h-10 items-center sm:min-h-8">
            <Checkbox checked={cal.showWeekends} onChange={(on) => updateSettings((s) => ({ ...s, calendar: { ...s.calendar, showWeekends: on } }))}>
              Fines de semana
            </Checkbox>
          </div>
          <div className="flex min-h-10 items-center sm:min-h-8">
            <Checkbox checked={cal.showWeekNumbers} onChange={(on) => updateSettings((s) => ({ ...s, calendar: { ...s.calendar, showWeekNumbers: on } }))}>
              Números de semana
            </Checkbox>
          </div>
        </div>
        {hiddenCount > 0 && (
          <Button
            className="mt-2"
            size="sm"
            variant="ghost"
            block
            onClick={() => {
              setHidden([]);
              setShowDone(true);
              writeShowDone(true);
            }}
          >
            Mostrar todo
          </Button>
        )}
      </Popover>
    </Page>
  );
}
