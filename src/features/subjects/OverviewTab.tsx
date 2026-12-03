/** Pestañas «Resumen» y «Notas» del detalle de una asignatura. */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, BookOpen, Calculator, CalendarClock, ClipboardList, Clock, Gauge, Timer } from 'lucide-react';
import { Badge, Banner, Button, Card, CardTitle, ProgressBar, ProgressRing, Textarea, cx } from '@/components/ui';
import { WEEKDAY_ABBR, addDaysISO, fmtDuration, isoWeekday, todayISO, weekStartISO } from '@/lib/dates';
import { fmtNum, fmtPct, pluralize } from '@/lib/format';
import type { CourseSummary } from '@/lib/grades';
import { DIFFICULTY_LABELS, priorityInfo, syllabusProgress } from '@/lib/labels';
import { saveSubject } from '@/state/actions';
import { isOverdue } from '@/state/selectors';
import { getData, useData } from '@/state/store';
import { openEditor } from '@/state/ui';
import type { Course, Subject } from '@/types';
import { ExamRow, TaskRow } from './ListTabs';
import { DifficultyDots, gradeClass, gradeText } from './shared';

export type SubjectTab = 'resumen' | 'temario' | 'horario' | 'examenes' | 'tareas' | 'notas';

function Stat({ icon, label, children, sub }: { icon: ReactNode; label: string; children: ReactNode; sub?: ReactNode }) {
  return (
    <Card className="flex min-w-0 flex-col">
      <p className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-faint [&>svg]:size-3.5">
        {icon}
        <span className="truncate">{label}</span>
      </p>
      <div className="mt-2 flex-1">{children}</div>
      {sub && <p className="mt-1 text-xs text-muted">{sub}</p>}
    </Card>
  );
}

function MoreLink({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="-my-1 inline-flex min-h-8 shrink-0 items-center gap-1 rounded-md px-1.5 text-xs font-medium text-accent hover:bg-accent/10"
    >
      {children}
      <ArrowRight className="size-3" aria-hidden />
    </button>
  );
}

/* ───────────── Resumen ───────────── */

export function OverviewTab({
  subject,
  course,
  summary,
  onTab,
}: {
  subject: Subject;
  course: Course | null;
  summary: CourseSummary | null;
  onTab: (tab: SubjectTab) => void;
}) {
  const exams = useData((s) => s.exams);
  const tasks = useData((s) => s.tasks);
  const logs = useData((s) => s.logs);
  const grades = useData((s) => s.grades);
  const today = todayISO();

  const upcoming = useMemo(
    () =>
      exams
        .filter((e) => e.subjectId === subject.id && e.date >= today)
        .sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '').localeCompare(b.time ?? '')),
    [exams, subject.id, today],
  );
  const pending = useMemo(
    () =>
      tasks
        .filter((t) => t.subjectId === subject.id && t.status !== 'done')
        .sort(
          (a, b) =>
            (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999') || priorityInfo(a.priority).rank - priorityInfo(b.priority).rank,
        ),
    [tasks, subject.id],
  );
  const study = useMemo(() => {
    const weekStart = weekStartISO(today);
    const weekEnd = addDaysISO(weekStart, 6);
    let week = 0;
    let total = 0;
    for (const l of logs) {
      if (l.subjectId !== subject.id) continue;
      total += l.minutes;
      if (l.date >= weekStart && l.date <= weekEnd) week += l.minutes;
    }
    return { week, total };
  }, [logs, subject.id, today]);

  const progress = syllabusProgress(subject);
  const average = summary?.provisional ?? null;
  const target = subject.targetGrade;
  const overdue = pending.filter((t) => isOverdue(t, today)).length;
  const todaySlots = subject.schedule.filter((s) => s.weekday === isoWeekday(today)).sort((a, b) => a.start.localeCompare(b.start));
  const weekDaysWithClass = [...new Set(subject.schedule.map((s) => s.weekday))].sort((a, b) => a - b);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          icon={<Calculator />}
          label="Media actual"
          sub={
            average === null ? (
              'Aún no hay notas'
            ) : (
              <>
                {summary?.complete ? 'Definitiva' : 'Provisional'}
                {target !== null && ` · objetivo ${fmtNum(target, 2, true)}`}
              </>
            )
          }
        >
          <button type="button" onClick={() => onTab('notas')} className="text-left" aria-label="Ver notas">
            <span className={cx('tabular text-3xl font-bold leading-none', gradeClass(average, course, target))}>
              {gradeText(average, course)}
            </span>
          </button>
        </Stat>

        <Stat
          icon={<BookOpen />}
          label="Temario"
          sub={
            subject.topics.length === 0
              ? 'Sin temas todavía'
              : `${subject.topics.filter((t) => t.status === 'studied' || t.status === 'mastered').length} de ${subject.topics.length} temas estudiados`
          }
        >
          <button type="button" onClick={() => onTab('temario')} className="flex items-center gap-3 text-left" aria-label="Ver temario">
            <ProgressRing value={progress} size={48} stroke={6} color={subject.color} />
            <span className="tabular text-3xl font-bold leading-none text-ink">{Math.round(progress * 100)}%</span>
          </button>
        </Stat>

        <Stat icon={<Timer />} label="Estudio esta semana" sub={`${fmtDuration(study.total)} en total`}>
          <span className="tabular text-3xl font-bold leading-none text-ink">{fmtDuration(study.week)}</span>
        </Stat>

        <Stat icon={<Gauge />} label="Dificultad" sub={subject.credits ? `${fmtNum(subject.credits, 1, true)} créditos` : undefined}>
          <span className="block text-xl font-bold leading-tight text-ink">{DIFFICULTY_LABELS[subject.difficulty - 1] ?? '—'}</span>
          <DifficultyDots value={subject.difficulty} color={subject.color} className="mt-2" />
        </Stat>
      </div>

      {target !== null && average !== null && course && (
        <TargetBanner average={average} target={target} course={course} summary={summary} subjectId={subject.id} />
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card padded={false}>
          <div className="px-4 pt-4 sm:px-5">
            <CardTitle
              icon={<CalendarClock />}
              action={upcoming.length > 0 ? <MoreLink onClick={() => onTab('examenes')}>Ver todos</MoreLink> : undefined}
            >
              Próximos exámenes
            </CardTitle>
          </div>
          {upcoming.length === 0 ? (
            <div className="px-4 pb-4 sm:px-5">
              <p className="text-sm text-muted">No hay exámenes a la vista.</p>
              <Button
                size="sm"
                variant="soft"
                className="mt-3 h-10 sm:h-8"
                onClick={() => openEditor({ kind: 'exam', defaults: { subjectId: subject.id } })}
              >
                Añadir examen
              </Button>
            </div>
          ) : (
            <ul className="divide-y divide-line border-t border-line">
              {upcoming.slice(0, 3).map((e) => (
                <ExamRow key={e.id} exam={e} subject={subject} course={course} grade={grades.find((g) => g.examId === e.id)} compact />
              ))}
            </ul>
          )}
        </Card>

        <Card padded={false}>
          <div className="px-4 pt-4 sm:px-5">
            <CardTitle
              icon={<ClipboardList />}
              action={pending.length > 0 ? <MoreLink onClick={() => onTab('tareas')}>Ver todas</MoreLink> : undefined}
            >
              Tareas pendientes
              {pending.length > 0 && <span className="ml-1.5 font-normal text-muted">{pending.length}</span>}
              {overdue > 0 && (
                <Badge tone="danger" className="ml-2 align-middle">
                  {overdue} con retraso
                </Badge>
              )}
            </CardTitle>
          </div>
          {pending.length === 0 ? (
            <div className="px-4 pb-4 sm:px-5">
              <p className="text-sm text-muted">No queda nada pendiente.</p>
              <Button
                size="sm"
                variant="soft"
                className="mt-3 h-10 sm:h-8"
                onClick={() => openEditor({ kind: 'task', defaults: { subjectId: subject.id } })}
              >
                Añadir tarea
              </Button>
            </div>
          ) : (
            <ul className="divide-y divide-line border-t border-line">
              {pending.slice(0, 4).map((t) => (
                <TaskRow key={t.id} task={t} />
              ))}
            </ul>
          )}
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardTitle icon={<Clock />} action={<MoreLink onClick={() => onTab('horario')}>Horario</MoreLink>}>
            Clases
          </CardTitle>
          {subject.schedule.length === 0 ? (
            <p className="text-sm text-muted">Sin horario. Añádelo para ver las clases en el calendario.</p>
          ) : (
            <>
              <p className="text-sm text-ink">
                {todaySlots.length > 0
                  ? `Hoy: ${todaySlots.map((s) => `${s.start}–${s.end}${s.room ? ` (${s.room})` : ''}`).join(', ')}`
                  : 'Hoy no hay clase.'}
              </p>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {weekDaysWithClass.map((wd) => (
                  <span
                    key={wd}
                    className="rounded-md px-2 py-1 text-[11px] font-semibold uppercase"
                    style={{ backgroundColor: `color-mix(in srgb, ${subject.color} 14%, transparent)`, color: subject.color }}
                  >
                    {WEEKDAY_ABBR[wd - 1]}
                  </span>
                ))}
                <span className="self-center text-xs text-muted">
                  {pluralize(subject.schedule.length, 'clase', 'clases')} a la semana
                </span>
              </div>
            </>
          )}
        </Card>

        <NotesCard subject={subject} />
      </div>
    </div>
  );
}

function TargetBanner({
  average,
  target,
  course,
  summary,
  subjectId,
}: {
  average: number;
  target: number;
  course: Course;
  summary: CourseSummary | null;
  subjectId: string;
}) {
  const reached = average >= target;
  const max = summary?.max ?? null;
  const impossible = !reached && max !== null && max < target;
  const simulator = (
    <Link
      to={`/notas/${subjectId}`}
      className="inline-flex min-h-8 items-center gap-1 whitespace-nowrap rounded-md px-1.5 text-xs font-semibold text-accent hover:bg-accent/10"
    >
      Simulador <ArrowRight className="size-3" aria-hidden />
    </Link>
  );
  if (reached) {
    return (
      <Banner tone="ok" title="Vas por encima de tu objetivo" action={simulator}>
        Tu media ({gradeText(average, course)}) supera el objetivo de {fmtNum(target, 2, true)}.
      </Banner>
    );
  }
  return (
    <Banner tone={impossible ? 'danger' : 'warn'} title={impossible ? 'El objetivo ya no es alcanzable' : 'Aún no llegas a tu objetivo'} action={simulator}>
      {impossible
        ? `Aunque saques la nota máxima en todo lo pendiente, te quedarías en ${gradeText(max, course)} (objetivo: ${fmtNum(target, 2, true)}).`
        : `Te faltan ${fmtNum(target - average, 2, true)} puntos para llegar a ${fmtNum(target, 2, true)}. Mira en el simulador qué necesitas sacar.`}
    </Banner>
  );
}

function NotesCard({ subject }: { subject: Subject }) {
  const [text, setText] = useState(subject.notes);
  const [focused, setFocused] = useState(false);

  // Si cambian desde otro sitio (editor, otro dispositivo) y no se está escribiendo, se actualizan.
  useEffect(() => {
    if (!focused) setText(subject.notes);
  }, [subject.notes, focused]);

  const save = () => {
    setFocused(false);
    const current = getData().subjects.find((s) => s.id === subject.id);
    const clean = text.trim();
    if (current && current.notes !== clean) saveSubject({ ...current, notes: clean });
  };

  return (
    <Card>
      <label htmlFor="subject-notes-inline" className="mb-3 block text-sm font-semibold text-ink">
        Notas de la asignatura
      </label>
      <Textarea
        id="subject-notes-inline"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onFocus={() => setFocused(true)}
        onBlur={save}
        rows={4}
        maxLength={2000}
        placeholder="Libro de texto, criterios del profesor, tutorías… Se guardan solas."
      />
    </Card>
  );
}

/* ───────────── Notas ───────────── */

export function GradesTab({ subject, course, summary }: { subject: Subject; course: Course | null; summary: CourseSummary | null }) {
  if (!course || !summary) {
    return <Banner tone="warn">Esta asignatura no pertenece a ningún curso, así que no se pueden calcular sus notas.</Banner>;
  }
  const target = subject.targetGrade;
  const hasGrades = summary.periods.some((p) => p.detail.hasItems);

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-wrap items-center gap-x-8 gap-y-4">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-wide text-faint">Nota final del curso</p>
            <p className="mt-1 flex items-baseline gap-2">
              <span className={cx('tabular text-4xl font-bold leading-none', gradeClass(summary.provisional, course, target))}>
                {gradeText(summary.provisional, course)}
              </span>
              {summary.provisional !== null && (
                <Badge tone={summary.complete ? 'ok' : 'neutral'}>{summary.complete ? 'Definitiva' : 'Provisional'}</Badge>
              )}
            </p>
          </div>
          <dl className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
            {target !== null && (
              <div>
                <dt className="text-xs text-muted">Objetivo</dt>
                <dd className="tabular font-semibold text-ink">{fmtNum(target, 2, true)}</dd>
              </div>
            )}
            {!summary.complete && summary.min !== null && summary.max !== null && (
              <div>
                <dt className="text-xs text-muted">Rango posible</dt>
                <dd className="tabular font-semibold text-ink">
                  {gradeText(summary.min, course)} – {gradeText(summary.max, course)}
                </dd>
              </div>
            )}
            <div>
              <dt className="text-xs text-muted">Calificado</dt>
              <dd className="tabular font-semibold text-ink">{fmtPct(summary.gradedPct, 0)}</dd>
            </div>
          </dl>
          <Link
            to={`/notas/${subject.id}`}
            className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-accent px-3.5 text-sm font-medium text-accent-fg shadow-card transition hover:brightness-110 sm:ml-auto sm:w-auto"
          >
            <Calculator className="size-4" aria-hidden />
            Abrir notas y simulador
          </Link>
        </div>
        {!hasGrades && (
          <p className="mt-4 text-sm text-muted">
            Todavía no hay notas. Añádelas en «Notas»: lo pendiente de calificar nunca cuenta como un cero.
          </p>
        )}
      </Card>

      <ul className="grid gap-3 sm:grid-cols-2">
        {summary.periods.map((p) => {
          const period = course.periods.find((x) => x.id === p.periodId);
          if (!period) return null;
          const used = summary.detail.periods.find((x) => x.periodId === p.periodId);
          // Notas reales sin calificar (las categorías vacías no cuentan como pendientes).
          const pendingItems =
            p.detail.categories.reduce((t, c) => t + c.pendingCount, 0) + p.detail.recoveries.filter((r) => r.pending).length;
          return (
            <li key={p.periodId}>
              <Link
                to={`/notas/${subject.id}?ev=${encodeURIComponent(p.periodId)}`}
                className="block h-full rounded-2xl border border-line bg-surface p-4 shadow-card transition hover:shadow-pop"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-ink">{period.name}</p>
                    <p className="mt-0.5 text-xs text-muted">
                      {period.kind === 'final'
                        ? 'Evaluación final'
                        : `${fmtPct(p.config.weight, 2)} de la nota del curso`}
                    </p>
                  </div>
                  <span className={cx('tabular text-2xl font-bold leading-none', gradeClass(p.provisional, course, target))}>
                    {gradeText(p.provisional, course)}
                  </span>
                </div>
                <ProgressBar value={p.gradedPct / 100} color={subject.color} className="mt-3" label={`Calificado: ${Math.round(p.gradedPct)} %`} />
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  {!p.detail.hasItems ? (
                    <Badge>Sin notas</Badge>
                  ) : (
                    <Badge tone={p.complete ? 'ok' : 'neutral'}>{p.complete ? 'Definitiva' : 'Provisional'}</Badge>
                  )}
                  {pendingItems > 0 && <Badge tone="warn">{pluralize(pendingItems, 'pendiente', 'pendientes')}</Badge>}
                  {p.detail.minFailed.length > 0 && <Badge tone="danger">Mínimo no alcanzado</Badge>}
                  {p.detail.recoveryApplied && <Badge tone="accent">Con recuperación</Badge>}
                  {used?.adjusted && <Badge tone="accent">Ajustada por evaluación continua</Badge>}
                </div>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
