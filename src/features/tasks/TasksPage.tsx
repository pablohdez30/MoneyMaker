import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  ArrowUpDown,
  CalendarCheck,
  CircleCheckBig,
  Inbox,
  ListFilter,
  ListTodo,
  PartyPopper,
  Plus,
  Search,
  SearchX,
  TriangleAlert,
  X,
} from 'lucide-react';
import {
  Button,
  DateField,
  EmptyState,
  IconButton,
  Menu,
  Page,
  ProgressBar,
  Select,
  cx,
  dateLabel,
} from '@/components/ui';
import { addDaysISO, todayISO } from '@/lib/dates';
import { fmtNum, pluralize } from '@/lib/format';
import { PRIORITIES, TASK_KINDS, TASK_STATUSES } from '@/lib/labels';
import { saveTask } from '@/state/actions';
import { newTask, remindersFromOffsets } from '@/state/defaults';
import { useCourseSubjects, useSubjectMap } from '@/state/selectors';
import { getData, useData } from '@/state/store';
import { openEditor } from '@/state/ui';
import type { ISODate, Priority, Task, TaskKind, TaskStatus } from '@/types';
import { TaskGroups } from './TaskList';
import {
  EMPTY_FILTERS,
  SORTS,
  VIEWS,
  activeFilterCount,
  computeStats,
  groupTasks,
  inView,
  loadPrefs,
  matchesFilters,
  savePrefs,
  type TaskFilters,
  type TaskPrefs,
  type TaskSort,
  type TaskView,
} from './taskUtils';

/** Fecha de hoy, actualizada si la app sigue abierta al cambiar de día. */
function useToday(): ISODate {
  const [today, setToday] = useState(todayISO);
  useEffect(() => {
    const check = () => setToday(todayISO());
    const timer = setInterval(check, 60_000);
    document.addEventListener('visibilitychange', check);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, []);
  return today;
}

function StatTile({
  label,
  value,
  hint,
  icon,
  tone,
  active,
  onClick,
  children,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  icon: ReactNode;
  tone?: 'danger' | 'ok';
  active?: boolean;
  onClick?: () => void;
  children?: ReactNode;
}) {
  const body = (
    <>
      <div className="flex items-center gap-2 text-xs font-medium text-muted">
        <span className={cx('[&>svg]:size-4', tone === 'danger' ? 'text-danger' : tone === 'ok' ? 'text-ok' : 'text-faint')}>{icon}</span>
        <span className="truncate">{label}</span>
      </div>
      <div className={cx('tabular mt-1.5 text-2xl font-bold leading-none tracking-tight', tone === 'danger' ? 'text-danger' : 'text-ink')}>{value}</div>
      {children}
      {hint && <p className="mt-1.5 truncate text-xs text-faint">{hint}</p>}
    </>
  );
  const cls = cx(
    'min-w-0 rounded-2xl border bg-surface p-3.5 text-left shadow-card transition duration-150',
    active ? 'border-accent/50 ring-2 ring-accent/15' : 'border-line',
  );
  if (!onClick) return <div className={cls}>{body}</div>;
  return (
    <button type="button" onClick={onClick} aria-pressed={active} className={cx(cls, 'hover:border-line-strong active:scale-[0.99]')}>
      {body}
    </button>
  );
}

export default function TasksPage() {
  const tasks = useData((s) => s.tasks);
  const subjectMap = useSubjectMap();
  const courseSubjects = useCourseSubjects();
  const today = useToday();
  const [params, setParams] = useSearchParams();
  const [prefs, setPrefsState] = useState<TaskPrefs>(loadPrefs);
  const [query, setQuery] = useState('');
  const [quickTitle, setQuickTitle] = useState('');
  const [quickDate, setQuickDate] = useState<ISODate | null | undefined>(undefined);
  const quickRef = useRef<HTMLInputElement>(null);

  const setPrefs = useCallback((patch: Partial<TaskPrefs>) => {
    setPrefsState((prev) => {
      const next = { ...prev, ...patch };
      savePrefs(next);
      return next;
    });
  }, []);
  const setFilter = (patch: Partial<TaskFilters>) => setPrefs({ filters: { ...prefs.filters, ...patch } });
  const { view, sort, filters } = prefs;
  const filterCount = activeFilterCount(filters);

  /** Valores que hereda una tarea nueva de la vista y los filtros actuales. */
  const contextDefaults = useCallback((): Partial<Task> => {
    const d: Partial<Task> = {};
    if (view === 'today') d.dueDate = today;
    else if (view === 'upcoming') d.dueDate = addDaysISO(today, 1);
    if (filters.subject && filters.subject !== 'none') d.subjectId = filters.subject;
    if (filters.priority) d.priority = filters.priority;
    if (filters.kind) d.kind = filters.kind;
    if (filters.status && filters.status !== 'done') d.status = filters.status;
    return d;
  }, [view, today, filters]);

  // Parámetros de la URL: ?nueva=1 abre el editor; ?vista= y ?asignatura= fijan la vista.
  useEffect(() => {
    const wantsNew = params.has('nueva');
    const vista = params.get('vista');
    const asignatura = params.get('asignatura');
    if (!wantsNew && !vista && !asignatura) return;
    const patch: Partial<TaskPrefs> = {};
    const v = VIEWS.find((x) => x.param === vista);
    if (v) patch.view = v.id;
    if (asignatura) {
      patch.filters = { ...EMPTY_FILTERS, subject: asignatura };
      patch.filtersOpen = true;
    }
    if (Object.keys(patch).length) setPrefs(patch);
    if (wantsNew) openEditor({ kind: 'task', defaults: asignatura ? { subjectId: asignatura } : contextDefaults() });
    const next = new URLSearchParams(params);
    next.delete('nueva');
    next.delete('vista');
    next.delete('asignatura');
    setParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  const stats = useMemo(() => computeStats(tasks, today), [tasks, today]);

  /** Tareas que pasan los filtros comunes (todo menos la vista y el estado). */
  const base = useMemo(
    () => tasks.filter((t) => matchesFilters(t, filters, query, subjectMap)),
    [tasks, filters, query, subjectMap],
  );

  const counts = useMemo(() => {
    const c: Record<TaskView, number> = { today: 0, upcoming: 0, overdue: 0, all: 0, done: 0 };
    for (const t of base) {
      for (const v of VIEWS) {
        // «Todas» cuenta lo que queda por hacer, no el histórico de completadas.
        if (v.id === 'all' ? t.status !== 'done' : inView(t, v.id, today, null)) c[v.id] += 1;
      }
    }
    return c;
  }, [base, today]);

  const statusFilter = view === 'done' ? null : filters.status;
  const visible = useMemo(() => base.filter((t) => inView(t, view, today, statusFilter)), [base, view, today, statusFilter]);

  const groups = useMemo(() => {
    const list = groupTasks(visible, view === 'done' ? 'date' : sort, view, today, subjectMap);
    // En «Hoy» se ve también lo que ya se ha terminado hoy.
    if (view === 'today' && !statusFilter) {
      const start = new Date(`${today}T00:00:00`).getTime();
      const doneToday = base
        .filter((t) => t.status === 'done' && (t.completedAt ?? 0) >= start)
        .sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0));
      if (doneToday.length) list.push({ id: 'done-today', label: 'Completadas hoy', tone: 'muted', tasks: doneToday });
    }
    return list;
  }, [visible, base, sort, view, today, subjectMap, statusFilter]);

  const quickDefault = contextDefaults().dueDate ?? null;
  const quickDue = quickDate === undefined ? quickDefault : quickDate;
  const canQuickAdd = view !== 'overdue' && view !== 'done';

  const submitQuick = (e: FormEvent) => {
    e.preventDefault();
    const title = quickTitle.trim();
    if (!title) return;
    const n = getData().settings.notifications.tasks;
    const defaults = contextDefaults();
    saveTask(
      newTask({
        ...defaults,
        title,
        dueDate: quickDue,
        reminders: quickDue ? remindersFromOffsets(n.offsets) : [],
      }),
    );
    setQuickTitle('');
    quickRef.current?.focus();
  };

  const clearAll = () => {
    setQuery('');
    setPrefs({ filters: { ...EMPTY_FILTERS } });
  };

  const subjectOptions = useMemo(() => {
    const list = [...courseSubjects];
    const selected = filters.subject && filters.subject !== 'none' ? subjectMap.get(filters.subject) : undefined;
    if (selected && !list.some((s) => s.id === selected.id)) list.push(selected);
    return list;
  }, [courseSubjects, filters.subject, subjectMap]);

  const subtitle =
    stats.open === 0
      ? tasks.length === 0
        ? 'Organiza tus tareas, trabajos y entregas'
        : 'No te queda nada pendiente'
      : `${pluralize(stats.open, 'pendiente', 'pendientes')}${stats.inProgress ? ` · ${stats.inProgress} en proceso` : ''}`;

  const sortLabel = SORTS.find((s) => s.id === sort)?.label ?? '';
  const searching = query.trim() !== '' || filterCount > 0;

  return (
    <Page
      title="Tareas"
      subtitle={subtitle}
      actions={
        <>
          <Button variant="primary" icon={<Plus className="size-4" />} className="max-sm:hidden" onClick={() => openEditor({ kind: 'task', defaults: contextDefaults() })}>
            Nueva tarea
          </Button>
          <IconButton label="Nueva tarea" variant="soft" className="sm:hidden" onClick={() => openEditor({ kind: 'task', defaults: contextDefaults() })}>
            <Plus className="size-5" />
          </IconButton>
        </>
      }
    >
      {/* Resumen */}
      <div className="stagger grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <StatTile
          label="Para hoy"
          value={stats.dueToday}
          hint={stats.dueToday === 0 ? 'Nada pendiente hoy' : stats.dueToday === 1 ? 'tarea pendiente' : 'tareas pendientes'}
          icon={<CalendarCheck />}
          active={view === 'today'}
          onClick={() => setPrefs({ view: 'today' })}
        />
        <StatTile
          label="Atrasadas"
          value={stats.overdue}
          hint={stats.overdue === 0 ? 'Todo al día' : 'fuera de plazo'}
          icon={<TriangleAlert />}
          tone={stats.overdue > 0 ? 'danger' : undefined}
          active={view === 'overdue'}
          onClick={() => setPrefs({ view: 'overdue' })}
        />
        <StatTile
          label="Hechas esta semana"
          value={stats.doneThisWeek}
          hint={stats.doneThisWeek === 1 ? 'tarea terminada' : 'tareas terminadas'}
          icon={<CircleCheckBig />}
          tone={stats.doneThisWeek > 0 ? 'ok' : undefined}
          active={view === 'done'}
          onClick={() => setPrefs({ view: 'done' })}
        />
        <StatTile
          label="Progreso semanal"
          value={stats.weekTotal === 0 ? '—' : `${fmtNum(stats.weekProgress * 100, 0)} %`}
          icon={<ListTodo />}
          hint={stats.weekTotal === 0 ? 'Sin tareas esta semana' : `${stats.doneThisWeek} de ${stats.weekTotal} esta semana`}
        >
          <ProgressBar className="mt-2" value={stats.weekProgress} height={5} color={stats.weekProgress >= 1 ? 'var(--ok)' : undefined} label="Progreso semanal" />
        </StatTile>
      </div>

      {/* Vistas rápidas */}
      <div role="tablist" aria-label="Vistas" className="no-scrollbar -mx-4 mt-4 flex gap-1.5 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        {VIEWS.map((v) => {
          const active = v.id === view;
          const n = counts[v.id];
          return (
            <button
              key={v.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setPrefs({ view: v.id })}
              className={cx(
                'inline-flex h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-xl border px-3.5 text-sm font-medium transition duration-150 sm:h-9',
                active ? 'border-accent bg-accent text-accent-fg shadow-card' : 'border-line bg-surface text-muted hover:text-ink',
              )}
            >
              {v.label}
              <span
                className={cx(
                  'tabular rounded-md px-1.5 text-[11px] font-semibold leading-5',
                  active ? 'bg-white/20' : v.id === 'overdue' && n > 0 ? 'bg-danger/10 text-danger' : 'bg-surface-2 text-muted',
                )}
              >
                {n}
              </span>
            </button>
          );
        })}
      </div>

      {/* Búsqueda, orden y filtros */}
      <div className="mt-3 flex items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" aria-hidden />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar tareas…"
            aria-label="Buscar tareas"
            enterKeyHint="search"
            className="h-10 w-full rounded-xl border border-line bg-surface pl-9 pr-9 text-sm text-ink transition placeholder:text-faint focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20 [&::-webkit-search-cancel-button]:hidden"
          />
          {query && (
            <button
              type="button"
              aria-label="Borrar búsqueda"
              onClick={() => setQuery('')}
              className="absolute right-1.5 top-1/2 flex size-7 -translate-y-1/2 items-center justify-center rounded-md text-faint hover:bg-surface-2 hover:text-ink"
            >
              <X className="size-3.5" />
            </button>
          )}
        </div>
        {view !== 'done' && (
          <Menu
            items={SORTS.map((s) => ({
              label: s.id === sort ? `${s.label} ✓` : s.label,
              onClick: () => setPrefs({ sort: s.id as TaskSort }),
            }))}
          >
            {(trigger) => (
              <Button {...trigger} aria-haspopup="menu" aria-label={`Ordenar por: ${sortLabel}`} title="Ordenar y agrupar" className="px-3" icon={<ArrowUpDown className="size-4 text-muted" />}>
                <span className="hidden sm:inline">{sortLabel}</span>
              </Button>
            )}
          </Menu>
        )}
        <Button
          aria-expanded={prefs.filtersOpen}
          aria-controls="task-filters"
          aria-label={filterCount ? `Filtros (${filterCount} activos)` : 'Filtros'}
          onClick={() => setPrefs({ filtersOpen: !prefs.filtersOpen })}
          className={cx('px-3', (prefs.filtersOpen || filterCount > 0) && 'border-accent/40 text-accent')}
          icon={<ListFilter className="size-4" />}
        >
          <span className="hidden sm:inline">Filtros</span>
          {filterCount > 0 && <span className="tabular rounded-md bg-accent px-1.5 text-[11px] font-semibold leading-5 text-accent-fg">{filterCount}</span>}
        </Button>
      </div>

      {prefs.filtersOpen && (
        <div id="task-filters" className="mt-2 animate-slide-up rounded-2xl border border-line bg-surface p-3 shadow-card">
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
            <Select
              aria-label="Filtrar por asignatura"
              value={filters.subject ?? ''}
              onChange={(e) => setFilter({ subject: e.target.value || null })}
            >
              <option value="">Todas las asignaturas</option>
              {subjectOptions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name || 'Sin nombre'}
                </option>
              ))}
              <option value="none">Sin asignatura</option>
            </Select>
            <Select
              aria-label="Filtrar por prioridad"
              value={filters.priority ?? ''}
              onChange={(e) => setFilter({ priority: (e.target.value || null) as Priority | null })}
            >
              <option value="">Cualquier prioridad</option>
              {PRIORITIES.map((p) => (
                <option key={p.id} value={p.id}>
                  Prioridad {p.label.toLowerCase()}
                </option>
              ))}
            </Select>
            <Select aria-label="Filtrar por tipo" value={filters.kind ?? ''} onChange={(e) => setFilter({ kind: (e.target.value || null) as TaskKind | null })}>
              <option value="">Cualquier tipo</option>
              {TASK_KINDS.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.label}
                </option>
              ))}
            </Select>
            <Select
              aria-label="Filtrar por estado"
              value={view === 'done' ? 'done' : (filters.status ?? '')}
              disabled={view === 'done'}
              onChange={(e) => setFilter({ status: (e.target.value || null) as TaskStatus | null })}
            >
              <option value="">Cualquier estado</option>
              {TASK_STATUSES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </Select>
          </div>
          {filterCount > 0 && (
            <div className="mt-2 flex justify-end">
              <Button variant="ghost" size="sm" icon={<X className="size-3.5" />} onClick={() => setPrefs({ filters: { ...EMPTY_FILTERS } })}>
                Quitar filtros
              </Button>
            </div>
          )}
        </div>
      )}

      {/* Alta rápida */}
      {canQuickAdd && (
        <form onSubmit={submitQuick} className="mt-3 flex items-center gap-2 rounded-2xl border border-dashed border-line-strong bg-surface p-1.5 pl-3 transition focus-within:border-accent focus-within:border-solid">
          <Plus className="size-4 shrink-0 text-faint" aria-hidden />
          <input
            ref={quickRef}
            value={quickTitle}
            onChange={(e) => setQuickTitle(e.target.value)}
            placeholder={quickDue ? `Añadir tarea para ${dateLabel(quickDue).toLowerCase()}…` : 'Añadir tarea…'}
            aria-label="Título de la nueva tarea"
            enterKeyHint="done"
            maxLength={200}
            className="h-10 min-w-0 flex-1 bg-transparent text-sm text-ink placeholder:text-faint focus:outline-none"
          />
          <DateField className="hidden w-40 shrink-0 sm:block" value={quickDue} onChange={(d) => setQuickDate(d)} placeholder="Sin fecha" />
          <Button type="submit" variant="soft" disabled={!quickTitle.trim()}>
            Añadir
          </Button>
        </form>
      )}

      {/* Lista */}
      <div className="mt-4">
        {groups.length > 0 ? (
          <>
            {sort === 'manual' && view !== 'done' && (
              <p className="mb-2 px-1 text-xs text-faint">Arrastra el asa de cada tarea para ordenarlas a tu gusto.</p>
            )}
            <TaskGroups key={`${view}:${sort}`} groups={groups} today={today} hideSingleHeader={view === 'today' || view === 'overdue' || sort === 'manual'} />
          </>
        ) : tasks.length === 0 ? (
          <EmptyState
            icon={<ListTodo />}
            title="Aún no tienes tareas"
            description="Apunta deberes, trabajos y entregas con su fecha límite, y divídelos en subtareas para ver tu progreso."
            action={
              <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => openEditor({ kind: 'task', defaults: contextDefaults() })}>
                Crear mi primera tarea
              </Button>
            }
          />
        ) : searching ? (
          <EmptyState
            icon={<SearchX />}
            title="Ninguna tarea coincide"
            description="Prueba con otras palabras o quita algún filtro."
            action={<Button onClick={clearAll}>Quitar búsqueda y filtros</Button>}
          />
        ) : view === 'today' ? (
          <EmptyState
            icon={<PartyPopper />}
            title="Nada para hoy"
            description={counts.upcoming > 0 ? 'Puedes adelantar alguna de las próximas tareas.' : 'Disfruta del día o apunta lo que tengas en mente.'}
            action={counts.upcoming > 0 ? <Button onClick={() => setPrefs({ view: 'upcoming' })}>Ver próximas</Button> : undefined}
          />
        ) : view === 'overdue' ? (
          <EmptyState icon={<CircleCheckBig />} title="Todo al día" description="No tienes ninguna tarea atrasada. ¡Buen trabajo!" />
        ) : view === 'upcoming' ? (
          <EmptyState icon={<Inbox />} title="Sin tareas próximas" description="Las tareas con fecha límite a partir de mañana aparecerán aquí." />
        ) : view === 'done' ? (
          <EmptyState icon={<CircleCheckBig />} title="Aún no has completado tareas" description="Cuando marques una tarea como hecha la verás aquí." />
        ) : (
          <EmptyState icon={<PartyPopper />} title="No te queda nada pendiente" description="Añade una tarea nueva cuando la necesites." />
        )}
      </div>
    </Page>
  );
}
