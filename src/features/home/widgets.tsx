/**
 * Elementos del panel de inicio. Cada uno lee los datos reales del almacén y
 * enlaza con su sección; ninguno guarda estado propio.
 */
import { useMemo, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  BookOpenCheck,
  CalendarClock,
  CalendarPlus,
  ChartColumn,
  CircleCheckBig,
  Clock,
  GraduationCap,
  ListTodo,
  NotebookPen,
  Play,
  Plus,
  Repeat,
  Timer,
  TriangleAlert,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  CheckCircle,
  EmptyState,
  IconButton,
  ProgressBar,
  ProgressRing,
  SubjectBadge,
  cx,
} from '@/components/ui';
import {
  addDaysISO,
  capitalize,
  diffDays,
  fmtDuration,
  fmtShort,
  friendlyDate,
  minToTime,
  relativeDay,
  timeToMin,
  toISO,
  weekStartISO,
} from '@/lib/dates';
import { fmtNum, pluralize } from '@/lib/format';
import { priorityInfo, sessionKindLabel } from '@/lib/labels';
import { missedSessions, sessionTotals } from '@/lib/planner';
import { setSessionStatus, setTaskStatus, taskProgress } from '@/state/actions';
import { isOverdue, useActiveCourse, useCourseSubjects, useOverallAverage, useSubjectMap } from '@/state/selectors';
import { useData } from '@/state/store';
import { setTimerTarget } from '@/state/timer';
import { openEditor, toast } from '@/state/ui';
import type { ISODate, StudySession, Task, WidgetId } from '@/types';

/* ───────────── Piezas comunes ───────────── */

function WidgetCard({
  title,
  icon,
  to,
  linkLabel,
  count,
  children,
  className,
}: {
  title: string;
  icon: ReactNode;
  /** Sección a la que lleva «Ver todo». */
  to?: string;
  linkLabel?: string;
  count?: number;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Card className={cx('flex min-w-0 flex-col', className)}>
      <div className="mb-3 flex items-center gap-2">
        <span className="text-muted [&>svg]:size-4">{icon}</span>
        <h2 className="min-w-0 flex-1 truncate text-sm font-semibold text-ink">
          {title}
          {count !== undefined && count > 0 && <span className="ml-1.5 font-normal text-faint">{count}</span>}
        </h2>
        {to && (
          <Link
            to={to}
            className="-mr-1.5 inline-flex h-8 shrink-0 items-center gap-1 rounded-lg px-2 text-xs font-medium text-muted transition hover:bg-surface-2 hover:text-ink"
          >
            {linkLabel ?? 'Ver todo'}
            <ArrowRight className="size-3.5" aria-hidden />
          </Link>
        )}
      </div>
      <div className="min-w-0 flex-1">{children}</div>
    </Card>
  );
}

const dayOf = (ms: number | null): ISODate | null => (ms ? toISO(new Date(ms)) : null);

function completeTask(task: Task): void {
  const previous = task.status;
  setTaskStatus(task.id, 'done');
  toast(task.recurrence ? 'Hecha. La tarea pasa a su próxima repetición.' : 'Tarea completada', {
    type: 'success',
    // Deshacer una tarea repetida implicaría borrar la copia del historial: no se ofrece.
    action: task.recurrence ? undefined : { label: 'Deshacer', onClick: () => setTaskStatus(task.id, previous) },
  });
}

function TaskRow({ task, today, showDate }: { task: Task; today: ISODate; showDate?: boolean }) {
  const prio = priorityInfo(task.priority);
  const overdue = isOverdue(task, today);
  const progress = task.subtasks.length > 0 ? taskProgress(task) : null;
  const done = task.status === 'done';
  return (
    <li className="group -mx-2 flex min-h-11 items-start gap-3 rounded-xl px-2 py-2 transition hover:bg-surface-2">
      <span className="mt-0.5">
        <CheckCircle
          checked={done}
          color={prio.color}
          label={done ? `Marcar «${task.title}» como pendiente` : `Completar «${task.title}»`}
          onChange={(checked) => (checked ? completeTask(task) : setTaskStatus(task.id, 'pending'))}
        />
      </span>
      <button
        type="button"
        className="min-w-0 flex-1 text-left"
        onClick={() => openEditor({ kind: 'task', id: task.id })}
        aria-label={`Abrir la tarea «${task.title || 'Sin título'}»`}
      >
        <span className={cx('block truncate text-sm', done ? 'text-muted line-through' : 'text-ink')}>
          {task.title || 'Sin título'}
        </span>
        <span className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-muted">
          {showDate && task.dueDate && (
            <span className={cx(overdue && 'font-medium text-danger')}>
              {overdue ? capitalize(relativeDay(task.dueDate, today)) : friendlyDate(task.dueDate, today)}
            </span>
          )}
          {task.dueTime && (
            <span className="inline-flex items-center gap-1">
              <Clock className="size-3" aria-hidden />
              {task.dueTime}
            </span>
          )}
          {task.priority === 'urgent' && <Badge color={prio.color}>Urgente</Badge>}
          {task.priority === 'high' && <Badge color={prio.color}>Alta</Badge>}
          {progress !== null && (
            <span className="tabular">
              {task.subtasks.filter((s) => s.done).length}/{task.subtasks.length} subtareas
            </span>
          )}
          {task.recurrence && <Repeat className="size-3" aria-label="Se repite" />}
          <SubjectBadge subjectId={task.subjectId} />
        </span>
      </button>
    </li>
  );
}

function MoreLink({ to, hidden }: { to: string; hidden: number }) {
  if (hidden <= 0) return null;
  return (
    <Link to={to} className="mt-1 inline-flex h-8 items-center text-xs font-medium text-accent hover:underline">
      y {hidden} más
    </Link>
  );
}

const byPriorityThenTime = (a: Task, b: Task) =>
  priorityInfo(a.priority).rank - priorityInfo(b.priority).rank ||
  (a.dueTime ?? '99:99').localeCompare(b.dueTime ?? '99:99') ||
  a.order - b.order;

/* ───────────── Resumen del día ───────────── */

function StatTile({
  to,
  icon,
  label,
  value,
  hint,
  tone = 'neutral',
}: {
  to: string;
  icon: ReactNode;
  label: string;
  value: string;
  hint: string;
  tone?: 'neutral' | 'accent' | 'danger' | 'ok';
}) {
  const tones = {
    neutral: 'bg-surface-2 text-muted',
    accent: 'bg-accent/10 text-accent',
    danger: 'bg-danger/10 text-danger',
    ok: 'bg-ok/12 text-ok',
  };
  return (
    <Link
      to={to}
      className="flex min-w-0 flex-col rounded-2xl border border-line bg-surface p-3.5 shadow-card transition hover:border-line-strong hover:bg-surface-2/60"
    >
      <span className={cx('mb-2.5 flex size-8 items-center justify-center rounded-lg [&>svg]:size-4', tones[tone])}>{icon}</span>
      <span className="truncate text-2xl font-semibold leading-tight text-ink">{value}</span>
      <span className="mt-0.5 truncate text-[13px] text-muted">{label}</span>
      <span className="mt-0.5 truncate text-xs text-faint">{hint}</span>
    </Link>
  );
}

export function SummaryWidget({ today }: { today: ISODate }) {
  const tasks = useData((s) => s.tasks);
  const exams = useData((s) => s.exams);
  const sessions = useData((s) => s.sessions);
  const logs = useData((s) => s.logs);
  const course = useActiveCourse();
  const overall = useOverallAverage();

  const stats = useMemo(() => {
    const dueToday = tasks.filter((t) => t.dueDate === today);
    const pendingToday = dueToday.filter((t) => t.status !== 'done').length;
    const doneToday = tasks.filter((t) => t.status === 'done' && dayOf(t.completedAt) === today).length;
    const overdue = tasks.filter((t) => isOverdue(t, today)).sort((a, b) => (a.dueDate ?? '').localeCompare(b.dueDate ?? ''));
    const upcoming = exams.filter((e) => e.date >= today).sort((a, b) => a.date.localeCompare(b.date));
    const soon = upcoming.filter((e) => diffDays(e.date, today) <= 30);
    const planned = sessionTotals(sessions, today, today).planned;
    const studied = logs.filter((l) => l.date === today).reduce((t, l) => t + l.minutes, 0);
    return { dueToday: dueToday.length, pendingToday, doneToday, overdue, upcoming, soon, planned, studied };
  }, [tasks, exams, sessions, logs, today]);

  const next = stats.upcoming[0];
  const nextIn = next ? diffDays(next.date, today) : null;
  const decimals = course?.rounding.decimals ?? 2;

  return (
    <section aria-label="Resumen del día" className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
      <StatTile
        to="/tareas"
        icon={<ListTodo />}
        label="Tareas de hoy"
        value={String(stats.pendingToday)}
        hint={stats.dueToday === 0 ? 'Nada con fecha de hoy' : `de ${stats.dueToday} con fecha de hoy`}
        tone="accent"
      />
      <StatTile
        to="/tareas"
        icon={<CircleCheckBig />}
        label="Completadas hoy"
        value={String(stats.doneToday)}
        hint={stats.doneToday === 0 ? 'Todavía ninguna' : stats.doneToday === 1 ? '¡Primera del día!' : '¡Buen ritmo!'}
        tone="ok"
      />
      <StatTile
        to="/tareas"
        icon={<TriangleAlert />}
        label="Atrasadas"
        value={String(stats.overdue.length)}
        hint={
          stats.overdue.length === 0
            ? 'Todo al día'
            : `La más antigua, ${relativeDay(stats.overdue[0].dueDate as ISODate, today).toLowerCase()}`
        }
        tone={stats.overdue.length > 0 ? 'danger' : 'neutral'}
      />
      <StatTile
        to="/calendario"
        icon={<GraduationCap />}
        label="Exámenes en 30 días"
        value={String(stats.soon.length)}
        hint={
          nextIn === null
            ? 'Ninguno a la vista'
            : nextIn === 0
              ? 'El próximo es hoy'
              : nextIn === 1
                ? 'El próximo, mañana'
                : `El próximo, en ${nextIn} días`
        }
        tone="neutral"
      />
      <StatTile
        to="/planificador"
        icon={<CalendarClock />}
        label="Estudio planificado hoy"
        value={stats.planned > 0 ? fmtDuration(stats.planned) : '0 min'}
        hint={stats.studied > 0 ? `Estudiado: ${fmtDuration(stats.studied)}` : 'Aún sin tiempo registrado'}
        tone="neutral"
      />
      <StatTile
        to="/notas"
        icon={<ChartColumn />}
        label="Media académica"
        value={overall?.average !== null && overall?.average !== undefined ? fmtNum(overall.average, decimals) : '—'}
        hint={
          !overall || overall.count === 0
            ? 'Sin notas todavía'
            : `${pluralize(overall.count, 'asignatura', 'asignaturas')} con nota`
        }
        tone="neutral"
      />
    </section>
  );
}

/* ───────────── Acceso rápido ───────────── */

export function QuickWidget({ today }: { today: ISODate }) {
  const navigate = useNavigate();
  const subjects = useCourseSubjects();

  const addGrade = () => {
    if (subjects.length === 0) {
      toast('Para apuntar una nota, crea primero una asignatura.', { type: 'info' });
      openEditor({ kind: 'subject' });
      return;
    }
    openEditor({ kind: 'grade' });
  };

  const actions: { label: string; icon: ReactNode; onClick: () => void }[] = [
    { label: 'Tarea', icon: <Plus />, onClick: () => openEditor({ kind: 'task', defaults: { dueDate: today } }) },
    { label: 'Examen', icon: <GraduationCap />, onClick: () => openEditor({ kind: 'exam' }) },
    { label: 'Nota', icon: <NotebookPen />, onClick: addGrade },
    { label: 'Evento', icon: <CalendarPlus />, onClick: () => openEditor({ kind: 'event', defaults: { date: today } }) },
    { label: 'Sesión', icon: <BookOpenCheck />, onClick: () => openEditor({ kind: 'session', defaults: { date: today } }) },
    { label: 'Temporizador', icon: <Timer />, onClick: () => navigate('/planificador?tab=temporizador') },
  ];

  return (
    <section aria-label="Acceso rápido" className="grid grid-cols-3 gap-2 sm:grid-cols-6 sm:gap-3">
      {actions.map((a) => (
        <button
          key={a.label}
          type="button"
          onClick={a.onClick}
          aria-label={a.label === 'Temporizador' ? 'Abrir el temporizador' : `Añadir ${a.label.toLowerCase()}`}
          className="flex min-h-[68px] min-w-0 flex-col items-center justify-center gap-1.5 rounded-2xl border border-line bg-surface px-2 py-3 text-[13px] font-medium text-ink shadow-card transition hover:border-accent/40 hover:bg-accent/5 active:bg-accent/10"
        >
          <span className="text-accent [&>svg]:size-5">{a.icon}</span>
          <span className="max-w-full truncate">{a.label}</span>
        </button>
      ))}
    </section>
  );
}

/* ───────────── Tareas de hoy / atrasadas / completadas ───────────── */

const MAX_ROWS = 6;

export function TodayWidget({ today }: { today: ISODate }) {
  const tasks = useData((s) => s.tasks);
  const list = useMemo(
    () => tasks.filter((t) => t.dueDate === today && t.status !== 'done').sort(byPriorityThenTime),
    [tasks, today],
  );
  const doneToday = useMemo(
    () => tasks.filter((t) => t.status === 'done' && dayOf(t.completedAt) === today).length,
    [tasks, today],
  );
  return (
    <WidgetCard title="Tareas de hoy" icon={<ListTodo />} to="/tareas" count={list.length}>
      {list.length === 0 ? (
        <EmptyState
          className="py-6"
          icon={<CircleCheckBig />}
          title={doneToday > 0 ? '¡Todo hecho por hoy!' : 'Nada pendiente para hoy'}
          description={
            doneToday > 0
              ? `Has completado ${pluralize(doneToday, 'tarea', 'tareas')} hoy.`
              : 'Las tareas con fecha límite de hoy aparecerán aquí.'
          }
          action={
            <Button size="sm" variant="soft" icon={<Plus className="size-4" />} onClick={() => openEditor({ kind: 'task', defaults: { dueDate: today } })}>
              Añadir tarea
            </Button>
          }
        />
      ) : (
        <>
          <ul>
            {list.slice(0, MAX_ROWS).map((t) => (
              <TaskRow key={t.id} task={t} today={today} />
            ))}
          </ul>
          <MoreLink to="/tareas" hidden={list.length - MAX_ROWS} />
        </>
      )}
    </WidgetCard>
  );
}

export function OverdueWidget({ today }: { today: ISODate }) {
  const tasks = useData((s) => s.tasks);
  const list = useMemo(
    () =>
      tasks
        .filter((t) => isOverdue(t, today))
        .sort((a, b) => (a.dueDate ?? '').localeCompare(b.dueDate ?? '') || byPriorityThenTime(a, b)),
    [tasks, today],
  );
  return (
    <WidgetCard title="Tareas atrasadas" icon={<TriangleAlert />} to="/tareas" count={list.length}>
      {list.length === 0 ? (
        <EmptyState className="py-6" icon={<CircleCheckBig />} title="Todo al día" description="No tienes ninguna tarea con la fecha límite pasada." />
      ) : (
        <>
          <ul>
            {list.slice(0, MAX_ROWS).map((t) => (
              <TaskRow key={t.id} task={t} today={today} showDate />
            ))}
          </ul>
          <MoreLink to="/tareas" hidden={list.length - MAX_ROWS} />
        </>
      )}
    </WidgetCard>
  );
}

export function CompletedWidget({ today }: { today: ISODate }) {
  const tasks = useData((s) => s.tasks);
  const list = useMemo(
    () =>
      tasks
        .filter((t) => t.status === 'done')
        .sort((a, b) => (b.completedAt ?? b.updatedAt) - (a.completedAt ?? a.updatedAt)),
    [tasks],
  );
  return (
    <WidgetCard title="Tareas completadas" icon={<CircleCheckBig />} to="/tareas" count={list.length}>
      {list.length === 0 ? (
        <EmptyState className="py-6" icon={<ListTodo />} title="Aún no hay tareas completadas" description="Cuando termines una tarea, aparecerá aquí." />
      ) : (
        <ul>
          {list.slice(0, 5).map((t) => {
            const when = dayOf(t.completedAt);
            return (
              <li key={t.id} className="-mx-2 flex min-h-11 items-start gap-3 rounded-xl px-2 py-2 transition hover:bg-surface-2">
                <span className="mt-0.5">
                  <CheckCircle
                    checked
                    color="var(--ok)"
                    label={`Marcar «${t.title}» como pendiente`}
                    onChange={() => {
                      setTaskStatus(t.id, 'pending');
                      toast('La tarea vuelve a estar pendiente', { action: { label: 'Deshacer', onClick: () => setTaskStatus(t.id, 'done') } });
                    }}
                  />
                </span>
                <button type="button" className="min-w-0 flex-1 text-left" onClick={() => openEditor({ kind: 'task', id: t.id })}>
                  <span className="block truncate text-sm text-muted line-through">{t.title || 'Sin título'}</span>
                  <span className="mt-0.5 flex flex-wrap items-center gap-x-2.5 text-xs text-faint">
                    {when && <span>{when === today ? 'Hoy' : capitalize(relativeDay(when, today))}</span>}
                    <SubjectBadge subjectId={t.subjectId} />
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </WidgetCard>
  );
}

/* ───────────── Próximos exámenes ───────────── */

export function ExamsWidget({ today }: { today: ISODate }) {
  const exams = useData((s) => s.exams);
  const subjects = useSubjectMap();
  const list = useMemo(
    () => exams.filter((e) => e.date >= today).sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '').localeCompare(b.time ?? '')),
    [exams, today],
  );
  return (
    <WidgetCard title="Próximos exámenes" icon={<GraduationCap />} to="/calendario" linkLabel="Calendario" count={list.length}>
      {list.length === 0 ? (
        <EmptyState
          className="py-6"
          icon={<GraduationCap />}
          title="Sin exámenes a la vista"
          description="Añade tus exámenes para ver cuántos días faltan y planificar el estudio."
          action={
            <Button size="sm" variant="soft" icon={<Plus className="size-4" />} onClick={() => openEditor({ kind: 'exam' })}>
              Añadir examen
            </Button>
          }
        />
      ) : (
        <>
          <ul className="space-y-1">
            {list.slice(0, 5).map((exam) => {
              const days = diffDays(exam.date, today);
              const subject = exam.subjectId ? subjects.get(exam.subjectId) : undefined;
              const urgent = days <= 3;
              return (
                <li key={exam.id}>
                  <button
                    type="button"
                    onClick={() => openEditor({ kind: 'exam', id: exam.id })}
                    className="-mx-2 flex min-h-12 w-[calc(100%+1rem)] items-center gap-3 rounded-xl px-2 py-2 text-left transition hover:bg-surface-2"
                  >
                    <span
                      className="h-9 w-1 shrink-0 rounded-full"
                      style={{ backgroundColor: subject?.color ?? 'var(--border-strong)' }}
                      aria-hidden
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-ink">{exam.title || subject?.name || 'Examen'}</span>
                      <span className="block truncate text-xs text-muted">
                        {capitalize(fmtShort(exam.date, today))}
                        {exam.time ? ` · ${exam.time}` : ''}
                        {subject ? ` · ${subject.name}` : ''}
                      </span>
                    </span>
                    <span
                      className={cx(
                        'shrink-0 rounded-lg px-2 py-1 text-center text-xs font-semibold',
                        urgent ? 'bg-danger/10 text-danger' : days <= 7 ? 'bg-warn/15 text-warn' : 'bg-surface-2 text-muted',
                      )}
                    >
                      {days === 0 ? 'Hoy' : days === 1 ? 'Mañana' : `${days} días`}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          <MoreLink to="/calendario?vista=agenda" hidden={list.length - 5} />
        </>
      )}
    </WidgetCard>
  );
}

/* ───────────── Plan de estudio de hoy ───────────── */

function SessionRow({ session }: { session: StudySession }) {
  const navigate = useNavigate();
  const done = session.status === 'done';
  const skipped = session.status === 'skipped';
  const end = session.startTime ? minToTime(timeToMin(session.startTime) + session.durationMin) : null;
  return (
    <li className="-mx-2 flex min-h-12 items-start gap-3 rounded-xl px-2 py-2 transition hover:bg-surface-2">
      <span className="mt-0.5">
        <CheckCircle
          checked={done}
          color="var(--accent)"
          label={done ? `Marcar «${session.title}» como no hecha` : `Marcar «${session.title}» como hecha`}
          onChange={(checked) => {
            setSessionStatus(session.id, checked ? 'done' : 'planned');
            if (checked) {
              toast('Sesión completada: tiempo registrado', {
                type: 'success',
                action: { label: 'Deshacer', onClick: () => setSessionStatus(session.id, 'planned') },
              });
            }
          }}
        />
      </span>
      <button type="button" className="min-w-0 flex-1 text-left" onClick={() => openEditor({ kind: 'session', id: session.id })}>
        <span className={cx('block truncate text-sm', done ? 'text-muted line-through' : 'text-ink')}>
          {session.title || 'Sesión de estudio'}
        </span>
        <span className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-muted">
          <span className="tabular">{session.startTime ? `${session.startTime}–${end}` : 'Sin hora'}</span>
          <span>{fmtDuration(session.durationMin)}</span>
          <span>{sessionKindLabel(session.kind)}</span>
          {skipped && <Badge tone="warn">{session.doneMin > 0 ? `A medias · ${fmtDuration(session.doneMin)}` : 'No hecha'}</Badge>}
          <SubjectBadge subjectId={session.subjectId} />
        </span>
      </button>
      {!done && (
        <IconButton
          label={`Iniciar el temporizador para «${session.title || 'la sesión'}»`}
          variant="soft"
          onClick={() => {
            setTimerTarget({ sessionId: session.id, subjectId: session.subjectId, topicId: session.topicId });
            navigate('/planificador?tab=temporizador');
          }}
        >
          <Play className="size-4" />
        </IconButton>
      )}
    </li>
  );
}

export function PlanWidget({ today }: { today: ISODate }) {
  const sessions = useData((s) => s.sessions);
  const exams = useData((s) => s.exams);
  const list = useMemo(
    () =>
      sessions
        .filter((s) => s.date === today)
        .sort((a, b) => (a.startTime ?? '99:99').localeCompare(b.startTime ?? '99:99') || a.createdAt - b.createdAt),
    [sessions, today],
  );
  const totals = useMemo(() => sessionTotals(sessions, today, today), [sessions, today]);
  const missed = useMemo(() => missedSessions(sessions, today).length, [sessions, today]);
  const hasExams = exams.some((e) => e.date > today);

  return (
    <WidgetCard title="Plan de estudio de hoy" icon={<CalendarClock />} to="/planificador" linkLabel="Planificador">
      {missed > 0 && (
        <Link
          to="/planificador"
          className="mb-3 flex items-center gap-2 rounded-xl border border-warn/30 bg-warn/10 px-3 py-2 text-xs text-ink hover:bg-warn/15"
        >
          <TriangleAlert className="size-4 shrink-0 text-warn" aria-hidden />
          <span className="min-w-0 flex-1">
            {missed === 1 ? 'Tienes 1 sesión sin hacer de días anteriores.' : `Tienes ${missed} sesiones sin hacer de días anteriores.`}{' '}
            <span className="font-medium text-accent">Reorganizar</span>
          </span>
        </Link>
      )}
      {list.length === 0 ? (
        <EmptyState
          className="py-6"
          icon={<CalendarClock />}
          title="No hay sesiones para hoy"
          description={
            hasExams
              ? 'Genera el plan de estudio para repartir el temario antes de tus exámenes.'
              : 'Añade un examen con su temario y el planificador repartirá el estudio por días.'
          }
          action={
            <Button size="sm" variant="soft" icon={<Plus className="size-4" />} onClick={() => openEditor({ kind: 'session', defaults: { date: today } })}>
              Añadir sesión
            </Button>
          }
        />
      ) : (
        <>
          <div className="mb-2">
            <div className="mb-1.5 flex items-baseline justify-between gap-3 text-xs text-muted">
              <span>
                Planificado <strong className="font-semibold text-ink">{fmtDuration(totals.planned)}</strong>
              </span>
              <span>
                Hecho <strong className="font-semibold text-ink">{fmtDuration(totals.done)}</strong>
              </span>
            </div>
            <ProgressBar value={totals.planned > 0 ? totals.done / totals.planned : 0} label="Progreso del plan de hoy" />
          </div>
          <ul>
            {list.slice(0, MAX_ROWS).map((s) => (
              <SessionRow key={s.id} session={s} />
            ))}
          </ul>
          <MoreLink to="/planificador" hidden={list.length - MAX_ROWS} />
        </>
      )}
    </WidgetCard>
  );
}

/* ───────────── Progreso diario y semanal ───────────── */

function RingStat({ label, value, main, detail }: { label: string; value: number; main: string; detail: string }) {
  return (
    <div className="flex min-w-0 flex-col items-center gap-1.5 text-center">
      <ProgressRing value={value} size={76} stroke={7} label={`${label}: ${Math.round(value * 100)} %`}>
        <span className="text-[15px] font-semibold leading-none text-ink">{Math.round(value * 100)}%</span>
      </ProgressRing>
      <span className="text-[13px] font-medium text-ink">{label}</span>
      <span className="max-w-full truncate text-xs text-muted">{main}</span>
      <span className="max-w-full truncate text-xs text-faint">{detail}</span>
    </div>
  );
}

export function ProgressWidget({ today }: { today: ISODate }) {
  const tasks = useData((s) => s.tasks);
  const sessions = useData((s) => s.sessions);
  const logs = useData((s) => s.logs);

  const p = useMemo(() => {
    const weekFrom = weekStartISO(today);
    const weekTo = addDaysISO(weekFrom, 6);
    const inWeek = (d: ISODate | null) => !!d && d >= weekFrom && d <= weekTo;

    // «Previstas»: las que vencen en el periodo más las que se han completado en él.
    const dayTasks = tasks.filter((t) => t.dueDate === today || (t.status === 'done' && dayOf(t.completedAt) === today));
    const dayDone = dayTasks.filter((t) => t.status === 'done').length;
    const weekTasks = tasks.filter((t) => inWeek(t.dueDate) || (t.status === 'done' && inWeek(dayOf(t.completedAt))));
    const weekDone = weekTasks.filter((t) => t.status === 'done').length;

    const dayPlanned = sessionTotals(sessions, today, today).planned;
    const weekPlanned = sessionTotals(sessions, weekFrom, weekTo).planned;
    const dayStudied = logs.filter((l) => l.date === today).reduce((t, l) => t + l.minutes, 0);
    const weekStudied = logs.filter((l) => inWeek(l.date)).reduce((t, l) => t + l.minutes, 0);
    return { dayTasks: dayTasks.length, dayDone, weekTasks: weekTasks.length, weekDone, dayPlanned, weekPlanned, dayStudied, weekStudied };
  }, [tasks, sessions, logs, today]);

  const ratio = (done: number, total: number) => (total > 0 ? Math.min(1, done / total) : done > 0 ? 1 : 0);
  const studyDetail = (planned: number) => (planned > 0 ? `de ${fmtDuration(planned)} planificados` : 'sin plan');

  return (
    <WidgetCard title="Progreso diario y semanal" icon={<ChartColumn />} to="/estadisticas" linkLabel="Estadísticas">
      <div className="grid grid-cols-2 gap-x-3 gap-y-5">
        <div>
          <p className="mb-3 text-center text-xs font-semibold uppercase tracking-wide text-faint">Hoy</p>
          <div className="grid grid-cols-2 gap-2">
            <RingStat
              label="Tareas"
              value={ratio(p.dayDone, p.dayTasks)}
              main={`${p.dayDone} de ${p.dayTasks}`}
              detail={p.dayTasks === 0 ? 'sin tareas' : 'completadas'}
            />
            <RingStat
              label="Estudio"
              value={ratio(p.dayStudied, p.dayPlanned)}
              main={fmtDuration(p.dayStudied)}
              detail={studyDetail(p.dayPlanned)}
            />
          </div>
        </div>
        <div>
          <p className="mb-3 text-center text-xs font-semibold uppercase tracking-wide text-faint">Esta semana</p>
          <div className="grid grid-cols-2 gap-2">
            <RingStat
              label="Tareas"
              value={ratio(p.weekDone, p.weekTasks)}
              main={`${p.weekDone} de ${p.weekTasks}`}
              detail={p.weekTasks === 0 ? 'sin tareas' : 'completadas'}
            />
            <RingStat
              label="Estudio"
              value={ratio(p.weekStudied, p.weekPlanned)}
              main={fmtDuration(p.weekStudied)}
              detail={studyDetail(p.weekPlanned)}
            />
          </div>
        </div>
      </div>
    </WidgetCard>
  );
}

/* ───────────── Media académica ───────────── */

export function AverageWidget() {
  const course = useActiveCourse();
  const overall = useOverallAverage();
  const subjects = useCourseSubjects();
  const decimals = course?.rounding.decimals ?? 2;
  const scaleMax = course?.scaleMax ?? 10;
  const passMark = course?.passMark ?? 5;

  const rows = useMemo(() => {
    const byId = new Map((overall?.bySubject ?? []).map((b) => [b.subjectId, b]));
    return subjects.map((s) => ({ subject: s, info: byId.get(s.id) })).filter((r) => r.info && r.info.rounded !== null);
  }, [subjects, overall]);

  const average = overall?.average ?? null;
  const allDefinitive = rows.length > 0 && rows.every((r) => r.info?.definitive);

  return (
    <WidgetCard title="Media académica" icon={<GraduationCap />} to="/notas" linkLabel="Notas">
      {average === null ? (
        <EmptyState
          className="py-6"
          icon={<NotebookPen />}
          title="Aún no hay notas"
          description="Apunta tus calificaciones y verás aquí tu media ponderada."
          action={
            <Button
              size="sm"
              variant="soft"
              icon={<Plus className="size-4" />}
              onClick={() => (subjects.length === 0 ? openEditor({ kind: 'subject' }) : openEditor({ kind: 'grade' }))}
            >
              {subjects.length === 0 ? 'Crear asignatura' : 'Añadir nota'}
            </Button>
          }
        />
      ) : (
        <>
          <div className="mb-4 flex items-end gap-3">
            <span className="text-[40px] font-bold leading-none tracking-tight text-ink">{fmtNum(average, decimals)}</span>
            <span className="pb-1 text-xs text-muted">
              sobre {fmtNum(scaleMax, 2, true)}
              <br />
              <Badge tone={average >= passMark ? 'ok' : 'danger'} className="mt-0.5">
                {allDefinitive ? 'Definitiva' : 'Provisional'}
              </Badge>
            </span>
          </div>
          <ul className="space-y-2.5">
            {rows.map(({ subject, info }) => {
              const grade = info?.rounded ?? 0;
              return (
                <li key={subject.id}>
                  <Link to={`/notas/${subject.id}`} className="group block" aria-label={`${subject.name}: ${fmtNum(grade, decimals)}`}>
                    <span className="mb-1 flex items-baseline justify-between gap-3 text-xs">
                      <span className="min-w-0 truncate text-muted group-hover:text-ink">{subject.name || 'Sin nombre'}</span>
                      <span className={cx('tabular shrink-0 font-semibold', grade < passMark ? 'text-danger' : 'text-ink')}>
                        {fmtNum(grade, decimals)}
                      </span>
                    </span>
                    <span className="relative block">
                      <ProgressBar value={scaleMax > 0 ? grade / scaleMax : 0} color={subject.color} height={6} />
                      {/* Marca del aprobado */}
                      <span
                        className="absolute -top-0.5 h-[10px] w-px bg-line-strong"
                        style={{ left: `${Math.min(100, (passMark / scaleMax) * 100)}%` }}
                        aria-hidden
                      />
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
          <p className="mt-3 text-xs text-faint">
            {overall?.weightedByCredits ? 'Media ponderada por créditos.' : 'Media de las asignaturas con nota.'} La marca indica el aprobado (
            {fmtNum(passMark, 2, true)}).
          </p>
        </>
      )}
    </WidgetCard>
  );
}

/* ───────────── Registro ───────────── */

export function renderWidget(id: WidgetId, today: ISODate): ReactNode {
  switch (id) {
    case 'summary':
      return <SummaryWidget today={today} />;
    case 'quick':
      return <QuickWidget today={today} />;
    case 'today':
      return <TodayWidget today={today} />;
    case 'overdue':
      return <OverdueWidget today={today} />;
    case 'exams':
      return <ExamsWidget today={today} />;
    case 'plan':
      return <PlanWidget today={today} />;
    case 'progress':
      return <ProgressWidget today={today} />;
    case 'average':
      return <AverageWidget />;
    case 'completed':
      return <CompletedWidget today={today} />;
    default:
      return null;
  }
}

/** Elementos que ocupan todo el ancho del panel. */
export const WIDE_WIDGETS: ReadonlySet<WidgetId> = new Set<WidgetId>(['summary', 'quick']);
