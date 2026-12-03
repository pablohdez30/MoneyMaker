/** Pestañas «Exámenes» y «Tareas» del detalle de una asignatura. */
import { useMemo, useState, type ReactNode } from 'react';
import { CalendarClock, ChevronDown, ClipboardList, Clock, ListChecks, MapPin, Plus, Repeat } from 'lucide-react';
import { Badge, Button, CheckCircle, EmptyState, SectionTitle, cx } from '@/components/ui';
import { capitalize, countdownLabel, fmtDate, fmtDuration, friendlyDate, todayISO } from '@/lib/dates';
import { fmtNum } from '@/lib/format';
import { priorityInfo, taskKindLabel } from '@/lib/labels';
import { saveTask, setTaskStatus } from '@/state/actions';
import { isOverdue } from '@/state/selectors';
import { useData } from '@/state/store';
import { openEditor, toast } from '@/state/ui';
import type { Course, Exam, GradeItem, Subject, Task } from '@/types';
import { urgencyTone } from './shared';

/* ───────────── Exámenes ───────────── */

export function ExamRow({
  exam,
  subject,
  course,
  grade,
  compact,
}: {
  exam: Exam;
  subject: Subject;
  course: Course | null;
  grade?: GradeItem;
  compact?: boolean;
}) {
  const today = todayISO();
  const past = exam.date < today;
  const tone = urgencyTone(exam.date, today);
  const topicNames = exam.topicIds
    .map((id) => subject.topics.find((t) => t.id === id)?.name)
    .filter((n): n is string => !!n);
  const scale = course?.scaleMax ?? 10;

  return (
    <li>
      <button
        type="button"
        onClick={() => openEditor({ kind: 'exam', id: exam.id })}
        className="flex w-full items-start gap-3 px-3 py-3 text-left transition hover:bg-surface-2 sm:px-4"
      >
        <span
          className={cx('flex w-11 shrink-0 flex-col items-center rounded-xl py-1.5 leading-none', past && 'opacity-60')}
          style={{ backgroundColor: `color-mix(in srgb, ${subject.color} 14%, transparent)`, color: subject.color }}
          aria-hidden
        >
          <span className="tabular text-base font-bold">{fmtDate(exam.date, 'd')}</span>
          <span className="mt-0.5 text-[10px] font-semibold uppercase">{fmtDate(exam.date, 'MMM').replace('.', '')}</span>
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium text-ink">{exam.title || 'Examen sin título'}</span>
          <span className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted">
            <span>
              {capitalize(fmtDate(exam.date, 'EEEE'))}
              {exam.time ? `, ${exam.time}` : ''}
            </span>
            {exam.durationMin ? (
              <span className="inline-flex items-center gap-1">
                <Clock className="size-3" aria-hidden />
                {fmtDuration(exam.durationMin)}
              </span>
            ) : null}
            {exam.location && !compact && (
              <span className="inline-flex min-w-0 items-center gap-1">
                <MapPin className="size-3 shrink-0" aria-hidden />
                <span className="truncate">{exam.location}</span>
              </span>
            )}
          </span>
          {!compact && (
            <span className="mt-1 block text-xs text-faint">
              {topicNames.length > 0
                ? `Entra: ${topicNames.join(' · ')}`
                : subject.topics.length > 0
                  ? 'Entra todo el temario'
                  : 'Sin temas asignados'}
            </span>
          )}
        </span>
        <span className="flex shrink-0 flex-col items-end gap-1">
          {past ? (
            grade && grade.score !== null ? (
              <Badge tone={course && (grade.score / (grade.maxScore || 1)) * scale < course.passMark ? 'danger' : 'ok'}>
                Nota: {fmtNum(grade.score, 2, true)}
                {grade.maxScore !== scale ? ` / ${fmtNum(grade.maxScore, 2, true)}` : ''}
              </Badge>
            ) : (
              <Badge>{grade ? 'Pendiente de nota' : capitalize(countdownLabel(exam.date, today).replace('Fue ', ''))}</Badge>
            )
          ) : (
            <Badge tone={tone === 'neutral' ? 'accent' : tone}>{countdownLabel(exam.date, today)}</Badge>
          )}
          {!exam.planEnabled && !past && !compact && <span className="text-[11px] text-faint">Fuera del plan</span>}
        </span>
      </button>
    </li>
  );
}

export function ExamsTab({ subject, course }: { subject: Subject; course: Course | null }) {
  const exams = useData((s) => s.exams);
  const grades = useData((s) => s.grades);
  const [showPast, setShowPast] = useState(false);
  const today = todayISO();

  const { upcoming, past } = useMemo(() => {
    const mine = exams.filter((e) => e.subjectId === subject.id);
    const key = (e: Exam) => `${e.date}T${e.time ?? '00:00'}`;
    return {
      upcoming: mine.filter((e) => e.date >= today).sort((a, b) => key(a).localeCompare(key(b))),
      past: mine.filter((e) => e.date < today).sort((a, b) => key(b).localeCompare(key(a))),
    };
  }, [exams, subject.id, today]);
  const gradeOf = (id: string) => grades.find((g) => g.examId === id);
  const create = () => openEditor({ kind: 'exam', defaults: { subjectId: subject.id } });

  if (upcoming.length === 0 && past.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-line-strong bg-surface">
        <EmptyState
          icon={<CalendarClock />}
          title="Sin exámenes"
          description="Añade los exámenes de esta asignatura con los temas que entran: aparecerán en el calendario y el planificador repartirá el estudio hasta la fecha."
          action={
            <Button variant="primary" icon={<Plus className="size-4" />} onClick={create}>
              Nuevo examen
            </Button>
          }
        />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <section>
        <SectionTitle
          action={
            <Button size="sm" variant="soft" icon={<Plus className="size-3.5" />} onClick={create} className="h-10 sm:h-8">
              Nuevo examen
            </Button>
          }
        >
          Próximos ({upcoming.length})
        </SectionTitle>
        {upcoming.length === 0 ? (
          <p className="rounded-2xl border border-line bg-surface px-4 py-5 text-center text-sm text-muted shadow-card">
            No hay exámenes a la vista.
          </p>
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
            {upcoming.map((e) => (
              <ExamRow key={e.id} exam={e} subject={subject} course={course} grade={gradeOf(e.id)} />
            ))}
          </ul>
        )}
      </section>

      {past.length > 0 && (
        <section>
          <Collapser open={showPast} onToggle={() => setShowPast((v) => !v)}>
            Pasados ({past.length})
          </Collapser>
          {showPast && (
            <ul className="mt-2 divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
              {past.map((e) => (
                <ExamRow key={e.id} exam={e} subject={subject} course={course} grade={gradeOf(e.id)} />
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}

/* ───────────── Tareas ───────────── */

export function TaskRow({ task }: { task: Task }) {
  const today = todayISO();
  const done = task.status === 'done';
  const overdue = isOverdue(task, today);
  const priority = priorityInfo(task.priority);
  const subDone = task.subtasks.filter((s) => s.done).length;

  const toggle = (checked: boolean) => {
    setTaskStatus(task.id, checked ? 'done' : 'pending');
    if (checked) {
      toast(task.recurrence ? 'Hecha. Pasa a la siguiente repetición.' : 'Tarea completada', {
        type: 'success',
        // Una tarea repetida no se puede «desmarcar» sin más: ya ha saltado de fecha.
        action: task.recurrence ? undefined : { label: 'Deshacer', onClick: () => saveTask(task) },
      });
    }
  };

  return (
    <li className="flex items-start gap-3 px-3 py-2.5 sm:px-4">
      <span className="flex h-6 items-center pt-0.5">
        <CheckCircle
          checked={done}
          onChange={toggle}
          color={priority.color}
          label={done ? `Marcar «${task.title}» como pendiente` : `Completar «${task.title}»`}
        />
      </span>
      <button type="button" onClick={() => openEditor({ kind: 'task', id: task.id })} className="min-w-0 flex-1 text-left">
        <span className={cx('block text-sm font-medium', done ? 'text-muted line-through decoration-faint' : 'text-ink')}>
          {task.title || 'Sin título'}
        </span>
        <span className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted">
          {task.dueDate && (
            <span className={cx(overdue && 'font-medium text-danger')}>
              {friendlyDate(task.dueDate, today)}
              {task.dueTime ? `, ${task.dueTime}` : ''}
            </span>
          )}
          {!task.dueDate && !done && <span>Sin fecha</span>}
          {task.kind !== 'task' && <span>{taskKindLabel(task.kind)}</span>}
          {task.subtasks.length > 0 && (
            <span className="inline-flex items-center gap-1">
              <ListChecks className="size-3" aria-hidden />
              {subDone}/{task.subtasks.length}
            </span>
          )}
          {task.durationMin ? <span>{fmtDuration(task.durationMin)}</span> : null}
          {task.recurrence && <Repeat className="size-3" aria-label="Se repite" />}
          {task.status === 'in_progress' && <span className="text-accent">En proceso</span>}
        </span>
      </button>
      {!done && task.priority !== 'medium' && (
        <Badge color={priority.color} className="mt-0.5 shrink-0">
          {priority.label}
        </Badge>
      )}
    </li>
  );
}

const DONE_PAGE = 15;

export function TasksTab({ subject }: { subject: Subject }) {
  const tasks = useData((s) => s.tasks);
  const [showDone, setShowDone] = useState(false);
  const [limit, setLimit] = useState(DONE_PAGE);
  const today = todayISO();

  const { pending, done, overdue } = useMemo(() => {
    const mine = tasks.filter((t) => t.subjectId === subject.id);
    const pendingList = mine
      .filter((t) => t.status !== 'done')
      .sort(
        (a, b) =>
          (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999') ||
          priorityInfo(a.priority).rank - priorityInfo(b.priority).rank ||
          a.order - b.order,
      );
    return {
      pending: pendingList,
      done: mine.filter((t) => t.status === 'done').sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0)),
      overdue: pendingList.filter((t) => isOverdue(t, today)).length,
    };
  }, [tasks, subject.id, today]);
  const create = () => openEditor({ kind: 'task', defaults: { subjectId: subject.id } });

  if (pending.length === 0 && done.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-line-strong bg-surface">
        <EmptyState
          icon={<ClipboardList />}
          title="Sin tareas"
          description="Las tareas, trabajos y entregas de esta asignatura aparecerán aquí."
          action={
            <Button variant="primary" icon={<Plus className="size-4" />} onClick={create}>
              Nueva tarea
            </Button>
          }
        />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <section>
        <SectionTitle
          action={
            <Button size="sm" variant="soft" icon={<Plus className="size-3.5" />} onClick={create} className="h-10 sm:h-8">
              Nueva tarea
            </Button>
          }
        >
          Pendientes ({pending.length}){overdue > 0 && <span className="ml-2 normal-case text-danger">{overdue} con retraso</span>}
        </SectionTitle>
        {pending.length === 0 ? (
          <p className="rounded-2xl border border-line bg-surface px-4 py-5 text-center text-sm text-muted shadow-card">
            Todo al día. No queda nada pendiente.
          </p>
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
            {pending.map((t) => (
              <TaskRow key={t.id} task={t} />
            ))}
          </ul>
        )}
      </section>

      {done.length > 0 && (
        <section>
          <Collapser open={showDone} onToggle={() => setShowDone((v) => !v)}>
            Completadas ({done.length})
          </Collapser>
          {showDone && (
            <>
              <ul className="mt-2 divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
                {done.slice(0, limit).map((t) => (
                  <TaskRow key={t.id} task={t} />
                ))}
              </ul>
              {done.length > limit && (
                <Button variant="ghost" size="sm" className="mt-2 h-10 sm:h-8" onClick={() => setLimit((n) => n + DONE_PAGE)}>
                  Ver {Math.min(DONE_PAGE, done.length - limit)} más
                </Button>
              )}
            </>
          )}
        </section>
      )}
    </div>
  );
}

/* ───────────── Común ───────────── */

export function Collapser({ open, onToggle, children }: { open: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-expanded={open}
      onClick={onToggle}
      className="flex min-h-10 items-center gap-1.5 rounded-lg pr-2 text-xs font-semibold uppercase tracking-wide text-faint transition hover:text-ink"
    >
      <ChevronDown className={cx('size-4 transition-transform', !open && '-rotate-90')} aria-hidden />
      {children}
    </button>
  );
}
