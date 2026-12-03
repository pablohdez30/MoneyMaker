import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, GraduationCap, ListTodo, Pencil, Plus, Target } from 'lucide-react';
import { Badge, Button, Card, EmptyState, IconButton, Menu, ProgressBar, SubjectAvatar, Switch } from '@/components/ui';
import { capitalize, countdownLabel, fmtDuration, fmtShort, todayISO } from '@/lib/dates';
import { fmtNum } from '@/lib/format';
import { TOPIC_STATUSES, topicStatusInfo } from '@/lib/labels';
import type { GoalReport } from '@/lib/planner';
import { saveExam, setTopicStatus } from '@/state/actions';
import { useSubjectMap } from '@/state/selectors';
import { useData } from '@/state/store';
import { openEditor, toast } from '@/state/ui';
import type { Exam, StudySession, Subject, Task, Topic } from '@/types';
import { ReportBadge } from './parts';
import { doneMinutes, setPlanner, usePlanView, type PlannerTab } from './planUtils';

export function GoalsTab({ goTab }: { goTab: (tab: PlannerTab) => void }) {
  const exams = useData((s) => s.exams);
  const sessions = useData((s) => s.sessions);
  const tasks = useData((s) => s.tasks);
  const planner = useData((s) => s.settings.planner);
  const subjects = useSubjectMap();
  const { result, preview } = usePlanView();
  const today = todayISO();

  const upcoming = useMemo(
    () => exams.filter((e) => e.date >= today).sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title, 'es')),
    [exams, today],
  );
  const plannable = useMemo(
    () =>
      tasks
        .filter((t) => !!t.durationMin && !!t.dueDate && t.dueDate >= today && t.status !== 'done')
        .sort((a, b) => (a.dueDate ?? '').localeCompare(b.dueDate ?? '')),
    [tasks, today],
  );
  const reportFor = (id: string, kind: GoalReport['kind']) => result?.reports.find((r) => r.goalId === id && r.kind === kind);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 flex-1 text-[13px] text-muted">
          Cada examen es un objetivo: el plan reparte sus temas, repasos y ejercicios hasta la víspera.
          {preview && planner.mode === 'manual' && ' Los tiempos son una vista previa de lo que saldría al generar el plan ahora.'}
        </p>
        <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => openEditor({ kind: 'exam' })}>
          Nuevo examen
        </Button>
      </div>

      {upcoming.length === 0 ? (
        <Card>
          <EmptyState
            icon={<GraduationCap />}
            title="No tienes exámenes próximos"
            description="Añade un examen con su fecha y los temas que entran para que el planificador reparta el estudio."
            action={
              <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => openEditor({ kind: 'exam' })}>
                Nuevo examen
              </Button>
            }
          />
        </Card>
      ) : (
        <div className="grid gap-4 xl:grid-cols-2">
          {upcoming.map((exam) => (
            <ExamGoal
              key={exam.id}
              exam={exam}
              subject={exam.subjectId ? subjects.get(exam.subjectId) : undefined}
              sessions={sessions.filter((s) => s.examId === exam.id)}
              report={reportFor(exam.id, 'exam')}
              today={today}
            />
          ))}
        </div>
      )}

      <Card>
        <Switch
          checked={planner.includeTasks}
          onChange={(includeTasks) => setPlanner({ includeTasks })}
          label="Incluir tareas en el plan"
          description="Las tareas con duración estimada y fecha límite reciben también sus sesiones de trabajo."
        />
        {planner.includeTasks &&
          (plannable.length === 0 ? (
            <p className="mt-3 text-[13px] text-muted">
              Ahora mismo ninguna tarea pendiente tiene duración estimada y fecha límite.{' '}
              <Link to="/tareas" className="font-semibold text-accent hover:underline">
                Ir a Tareas
              </Link>
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-line">
              {plannable.map((task) => (
                <TaskGoal key={task.id} task={task} subject={task.subjectId ? subjects.get(task.subjectId) : undefined} report={reportFor(task.id, 'task')} />
              ))}
            </ul>
          ))}
      </Card>

      <p className="text-center text-[13px] text-muted">
        ¿El plan no cabe?{' '}
        <button type="button" className="font-semibold text-accent hover:underline" onClick={() => goTab('disponibilidad')}>
          Revisa tu disponibilidad
        </button>
      </p>
    </div>
  );
}

/* ───────────── Examen ───────────── */

function ExamGoal({
  exam,
  subject,
  sessions,
  report,
  today,
}: {
  exam: Exam;
  subject: Subject | undefined;
  sessions: StudySession[];
  report: GoalReport | undefined;
  today: string;
}) {
  const course = useData((s) => s.courses.find((c) => c.id === subject?.courseId));
  const topics: Topic[] = subject ? (exam.topicIds.length > 0 ? subject.topics.filter((t) => exam.topicIds.includes(t.id)) : subject.topics) : [];
  const done = sessions.reduce((t, s) => t + doneMinutes(s), 0);
  const planned = sessions.filter((s) => s.status === 'planned' && s.date >= today).reduce((t, s) => t + (s.durationMin - s.doneMin), 0);
  const required = report?.requiredMin ?? planned;
  const total = done + Math.max(required, planned);
  const target = exam.targetGrade ?? subject?.targetGrade ?? null;
  const isToday = exam.date === today;
  const color = subject?.color ?? '#64748b';

  return (
    <Card className={exam.planEnabled ? undefined : 'opacity-80'}>
      <div className="flex items-start gap-3">
        <SubjectAvatar color={color} icon={subject?.icon ?? 'GraduationCap'} />
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-sm font-semibold text-ink">{exam.title || subject?.name || 'Examen'}</h3>
          <p className="truncate text-xs text-muted">
            {subject?.name ?? 'Sin asignatura'} · {capitalize(fmtShort(exam.date))}
            {exam.time ? `, ${exam.time}` : ''}
          </p>
        </div>
        <IconButton label="Editar examen" onClick={() => openEditor({ kind: 'exam', id: exam.id })}>
          <Pencil className="size-4" />
        </IconButton>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Badge tone={isToday ? 'danger' : 'accent'}>{countdownLabel(exam.date, today)}</Badge>
        {exam.planEnabled && !isToday && report && <ReportBadge status={report.status} />}
        {target !== null && (
          <Badge>
            <Target className="size-3" /> Objetivo: {fmtNum(target, 2, true)}
            {course && course.scaleMax !== 10 ? ` / ${fmtNum(course.scaleMax, 2, true)}` : ''}
          </Badge>
        )}
      </div>

      {!isToday && (
        <div className="mt-3.5">
          <Switch
            checked={exam.planEnabled}
            onChange={(planEnabled) => {
              saveExam({ ...exam, planEnabled });
              toast(planEnabled ? 'El examen vuelve a entrar en el plan.' : 'El examen ya no se planifica automáticamente.');
            }}
            label="Incluir en el plan"
            description={exam.planEnabled ? undefined : 'El planificador automático ignora este examen.'}
          />
        </div>
      )}

      {exam.planEnabled && !isToday && (
        <div className="mt-3.5">
          <ProgressBar value={total > 0 ? done / total : 0} color={color} label="Progreso de la preparación" />
          <dl className="tabular mt-2 grid grid-cols-3 gap-2 text-center">
            <Stat label="Hecho" value={fmtDuration(done)} />
            <Stat label="Planificado" value={fmtDuration(planned)} />
            <Stat label="Por hacer" value={fmtDuration(required)} />
          </dl>
          {report && report.status !== 'ok' && report.status !== 'done' && <p className="mt-2.5 text-[13px] text-muted">{report.message}</p>}
          {report?.suggestion && <p className="mt-1 text-[13px] text-ink">{report.suggestion}</p>}
        </div>
      )}

      <div className="mt-4 border-t border-line pt-3">
        <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-faint">
          {exam.topicIds.length > 0 ? `Temas que entran (${topics.length})` : `Todo el temario (${topics.length})`}
        </p>
        {!subject ? (
          <p className="text-[13px] text-muted">Asigna una asignatura al examen para repartir el estudio por temas.</p>
        ) : topics.length === 0 ? (
          <p className="text-[13px] text-muted">
            Esta asignatura aún no tiene temario.{' '}
            <Link to={`/asignaturas/${subject.id}?tab=temario`} className="font-semibold text-accent hover:underline">
              Añadir temas
            </Link>
          </p>
        ) : (
          <ul className="divide-y divide-line">
            {topics.map((topic) => (
              <li key={topic.id} className="flex min-h-11 items-center gap-2 py-1">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] text-ink">{topic.name || 'Tema sin nombre'}</span>
                  <span className="tabular block text-xs text-faint">{fmtDuration((topic.estMin ?? subject.defaultTopicMin) || 0)}</span>
                </span>
                <TopicStatusMenu subject={subject} topic={topic} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-surface-2 px-1.5 py-2">
      <dt className="text-[11px] uppercase tracking-wide text-faint">{label}</dt>
      <dd className="mt-0.5 text-[13px] font-semibold text-ink">{value}</dd>
    </div>
  );
}

function TopicStatusMenu({ subject, topic }: { subject: Subject; topic: Topic }) {
  const info = topicStatusInfo(topic.status);
  return (
    <Menu
      items={TOPIC_STATUSES.map((st) => ({
        label: st.id === topic.status ? `✓ ${st.label}` : st.label,
        icon: <span className="block size-2.5 rounded-full" style={{ backgroundColor: st.color }} />,
        onClick: () => setTopicStatus(subject.id, topic.id, st.id),
      }))}
    >
      {(props) => (
        <button
          type="button"
          {...props}
          aria-label={`Estado de «${topic.name}»: ${info.label}. Cambiar`}
          className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-surface-2 pl-2.5 pr-1.5 text-xs font-medium text-ink transition hover:bg-surface-3"
        >
          <span className="size-2 rounded-full" style={{ backgroundColor: info.color }} aria-hidden />
          <span className="max-w-[9.5rem] truncate">{info.label}</span>
          <ChevronDown className="size-3.5 text-faint" />
        </button>
      )}
    </Menu>
  );
}

/* ───────────── Tarea ───────────── */

function TaskGoal({ task, subject, report }: { task: Task; subject: Subject | undefined; report: GoalReport | undefined }) {
  return (
    <li className="flex min-h-12 items-center gap-3 py-2">
      <ListTodo className="size-4 shrink-0" style={{ color: subject?.color ?? 'var(--muted)' }} />
      <button type="button" className="min-w-0 flex-1 text-left" onClick={() => openEditor({ kind: 'task', id: task.id })}>
        <span className="block truncate text-sm text-ink">{task.title || 'Tarea'}</span>
        <span className="tabular block truncate text-xs text-muted">
          {task.dueDate ? capitalize(fmtShort(task.dueDate)) : ''} · {fmtDuration(task.durationMin ?? 0)}
          {subject ? ` · ${subject.name}` : ''}
        </span>
      </button>
      {report && <ReportBadge status={report.status} />}
    </li>
  );
}
