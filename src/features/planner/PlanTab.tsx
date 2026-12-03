import { useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  BedDouble,
  BookOpen,
  CalendarClock,
  ChevronDown,
  GraduationCap,
  ListChecks,
  Plus,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import { Badge, Banner, Button, Card, CardTitle, EmptyState, IconButton, ProgressBar, Segmented, Spinner, cx } from '@/components/ui';
import {
  addDaysISO,
  capitalize,
  countdownLabel,
  dateRange,
  diffDays,
  fmtDate,
  fmtDuration,
  friendlyDate,
  relativeDay,
  todayISO,
  weekStartISO,
} from '@/lib/dates';
import { pluralize } from '@/lib/format';
import { availabilityFor, missedSessions, sessionTotals, type GoalReport } from '@/lib/planner';
import { setSessionStatus } from '@/state/actions';
import { usePlan } from '@/state/plan';
import { useData } from '@/state/store';
import { openEditor, toast } from '@/state/ui';
import type { Exam, ISODate, StudySession } from '@/types';
import { ReportBadge, SessionRow } from './parts';
import { REPORT_STATUS, doneMinutes, reorganize, setPlanner, sortSessions, usePlanView, type PlannerTab } from './planUtils';

const PAGE_DAYS = 14;

export function PlanTab({ goTab }: { goTab: (tab: PlannerTab) => void }) {
  const sessions = useData((s) => s.sessions);
  const exams = useData((s) => s.exams);
  const logs = useData((s) => s.logs);
  const planner = useData((s) => s.settings.planner);
  const hasSubjects = useData((s) => s.subjects.length > 0);
  const appliedAt = usePlan((s) => s.appliedAt);
  const { result, stale, preview } = usePlanView();
  const [days, setDays] = useState(PAGE_DAYS);
  const today = todayISO();
  const auto = planner.mode === 'auto';

  const byDate = useMemo(() => {
    const map = new Map<ISODate, StudySession[]>();
    for (const s of sortSessions(sessions)) {
      const list = map.get(s.date);
      if (list) list.push(s);
      else map.set(s.date, [s]);
    }
    return map;
  }, [sessions]);
  const examsByDate = useMemo(() => {
    const map = new Map<ISODate, Exam[]>();
    for (const e of exams) {
      const list = map.get(e.date);
      if (list) list.push(e);
      else map.set(e.date, [e]);
    }
    return map;
  }, [exams]);
  const loadByDate = useMemo(() => new Map((result?.days ?? []).map((d) => [d.date, d])), [result]);

  const missed = useMemo(() => sortSessions(missedSessions(sessions, today)), [sessions, today]);
  const upcoming = sessions.filter((s) => s.date >= today);
  const pendingAuto = upcoming.some((s) => s.auto && s.status === 'planned');
  const futureExams = exams.filter((e) => e.date > today);
  const lastDate = upcoming.reduce((max, s) => (s.date > max ? s.date : max), today);
  const rangeEnd = addDaysISO(today, days - 1);
  const beyond = upcoming.filter((s) => s.date > rangeEnd).length;
  const reports = useMemo(
    () => [...(result?.reports ?? [])].sort((a, b) => REPORT_STATUS[a.status].rank - REPORT_STATUS[b.status].rank || a.deadline.localeCompare(b.deadline)),
    [result],
  );
  const warnings = (result?.warnings ?? []).filter((w) => !w.startsWith('No hay exámenes'));

  const monday = weekStartISO(today);
  const week = sessionTotals(sessions, monday, addDaysISO(monday, 6));
  const dayTotals = sessionTotals(sessions, today, today);
  const studiedToday = logs.filter((l) => l.date === today).reduce((t, l) => t + l.minutes, 0);

  const nothingToPlan = futureExams.length === 0 && upcoming.length === 0 && missed.length === 0 && reports.length === 0;

  const header = (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented
          ariaLabel="Modo del planificador"
          value={planner.mode}
          onChange={(mode) => {
            setPlanner({ mode });
            toast(mode === 'auto' ? 'Modo automático: el plan se rehará solo cuando haga falta.' : 'Modo manual: el plan solo cambia cuando tú lo pidas.');
          }}
          options={[
            { value: 'auto', label: 'Automático', icon: <Sparkles className="size-3.5" /> },
            { value: 'manual', label: 'Manual' },
          ]}
        />
        {stale && auto && (
          <span className="inline-flex items-center gap-2 text-xs text-muted">
            <Spinner className="size-3.5" /> Actualizando el plan…
          </span>
        )}
      </div>
      <p className="mt-2.5 text-[13px] text-muted">
        {auto
          ? 'El plan se rehace solo cuando cambian tus exámenes, el temario o tu disponibilidad, o cuando dejas sesiones sin hacer.'
          : 'El plan solo cambia cuando pulsas el botón. Puedes mover, fijar y editar las sesiones a mano.'}
      </p>
      <Button
        variant="primary"
        block
        className="mt-3.5"
        icon={pendingAuto ? <RefreshCw className="size-4" /> : <Sparkles className="size-4" />}
        onClick={() => void reorganize()}
      >
        {pendingAuto ? 'Reorganizar' : 'Generar plan'}
      </Button>
      {appliedAt && (
        <p className="mt-2 text-center text-xs text-faint">Última actualización: hoy a las {fmtDate(new Date(appliedAt), 'HH:mm')}</p>
      )}
    </Card>
  );

  if (nothingToPlan) {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        {header}
        <Card>
          <EmptyState
            icon={<CalendarClock />}
            title="Todavía no hay nada que planificar"
            description="El planificador reparte el estudio de cada examen entre tus días libres. Solo necesita estos tres datos:"
          />
          <ol className="space-y-2">
            <Step
              n={1}
              done={hasSubjects}
              title="Crea tus asignaturas y su temario"
              text="Cada tema lleva su tiempo estimado y su estado (no empezado, estudiado…)."
              action={
                <Link to="/asignaturas" className="text-[13px] font-semibold text-accent hover:underline">
                  Ir a Asignaturas
                </Link>
              }
            />
            <Step
              n={2}
              done={futureExams.length > 0}
              title="Añade un examen con los temas que entran"
              text="La fecha del examen marca hasta cuándo hay que repartir el estudio."
              action={
                <button type="button" onClick={() => openEditor({ kind: 'exam' })} className="text-[13px] font-semibold text-accent hover:underline">
                  Nuevo examen
                </button>
              }
            />
            <Step
              n={3}
              done={false}
              title="Indica cuánto puedes estudiar cada día"
              text="Horas por día de la semana, días de descanso y duración de las sesiones."
              action={
                <button type="button" onClick={() => goTab('disponibilidad')} className="text-[13px] font-semibold text-accent hover:underline">
                  Ver disponibilidad
                </button>
              }
            />
          </ol>
          <p className="mt-4 text-center text-[13px] text-muted">
            Después pulsa «Generar plan». También puedes añadir sesiones sueltas con «Añadir sesión».
          </p>
        </Card>
      </div>
    );
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start">
      {/* Columna lateral (arriba en móvil) */}
      <aside className="space-y-4 lg:sticky lg:top-6 lg:order-2">
        {header}

        <Card>
          <CardTitle icon={<ListChecks />}>Esta semana</CardTitle>
          <div className="flex items-baseline justify-between gap-2 text-sm">
            <span className="tabular font-semibold text-ink">{fmtDuration(week.done)}</span>
            <span className="tabular text-muted">de {fmtDuration(week.planned)} planificadas</span>
          </div>
          <ProgressBar className="mt-2" value={week.planned > 0 ? week.done / week.planned : 0} label="Progreso semanal del plan" />
          <dl className="mt-3.5 grid grid-cols-2 gap-2 text-center">
            <div className="rounded-xl bg-surface-2 px-2 py-2.5">
              <dt className="text-[11px] uppercase tracking-wide text-faint">Plan de hoy</dt>
              <dd className="tabular mt-0.5 text-sm font-semibold text-ink">
                {fmtDuration(dayTotals.done)} <span className="font-normal text-muted">/ {fmtDuration(dayTotals.planned)}</span>
              </dd>
            </div>
            <div className="rounded-xl bg-surface-2 px-2 py-2.5">
              <dt className="text-[11px] uppercase tracking-wide text-faint">Estudiado hoy</dt>
              <dd className="tabular mt-0.5 text-sm font-semibold text-ink">{fmtDuration(studiedToday)}</dd>
            </div>
          </dl>
        </Card>

        <Feasibility reports={reports} preview={preview && !auto} onGoals={() => goTab('objetivos')} />
      </aside>

      {/* Columna principal */}
      <div className="min-w-0 space-y-4 lg:order-1">
        {warnings.map((w) => (
          <Banner key={w} tone="danger" title="El plan no es realista">
            {w} Mira el detalle en «Viabilidad del plan» o amplía tu{' '}
            <button type="button" className="font-semibold text-ink underline" onClick={() => goTab('disponibilidad')}>
              disponibilidad
            </button>
            .
          </Banner>
        ))}

        {stale && !auto && (
          <Banner
            tone="warn"
            title="El plan no está al día"
            action={
              <Button size="sm" variant="secondary" onClick={() => void reorganize()}>
                Reorganizar
              </Button>
            }
          >
            Han cambiado tus exámenes, el temario, la disponibilidad o el progreso desde la última vez que se generó.
          </Banner>
        )}

        {missed.length > 0 && (
          <Card className="border-warn/40">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-ink">
                  {missed.length === 1 ? 'Tienes 1 sesión sin hacer de días anteriores' : `Tienes ${missed.length} sesiones sin hacer de días anteriores`}
                </h3>
                <p className="mt-0.5 text-[13px] text-muted">
                  Marca las que sí hiciste. Al reorganizar, el resto se reparte en los próximos días sin perder lo ya estudiado.
                </p>
              </div>
              <div className="flex shrink-0 gap-2">
                <Button
                  size="sm"
                  onClick={() => {
                    for (const s of missed) setSessionStatus(s.id, 'done');
                    toast(`${pluralize(missed.length, 'sesión marcada', 'sesiones marcadas')} como hechas.`, { type: 'success' });
                  }}
                >
                  Las hice todas
                </Button>
                <Button size="sm" variant="primary" icon={<RefreshCw className="size-3.5" />} onClick={() => void reorganize()}>
                  Reorganizar
                </Button>
              </div>
            </div>
            <ul className="mt-2 divide-y divide-line">
              {missed.map((s) => (
                <SessionRow key={s.id} session={s} showDate onTimerStarted={() => goTab('temporizador')} />
              ))}
            </ul>
          </Card>
        )}

        <div className="space-y-3">
          {dateRange(today, rangeEnd).map((date) => (
            <DayCard
              key={date}
              date={date}
              today={today}
              sessions={byDate.get(date) ?? []}
              exams={examsByDate.get(date) ?? []}
              configured={availabilityFor(planner, date)}
              capacity={loadByDate.get(date)?.capacity}
              onTimerStarted={() => goTab('temporizador')}
            />
          ))}
        </div>

        <div className="flex flex-col items-center gap-1.5 pt-1">
          <Button onClick={() => setDays((d) => d + PAGE_DAYS)} icon={<ChevronDown className="size-4" />}>
            Ver más días
          </Button>
          <p className="text-xs text-faint">
            {beyond > 0
              ? `Quedan ${pluralize(beyond, 'sesión', 'sesiones')} más, hasta el ${fmtDate(lastDate, "d 'de' MMMM")}.`
              : `Mostrando hasta el ${fmtDate(rangeEnd, "d 'de' MMMM")}.`}
          </p>
        </div>
      </div>
    </div>
  );
}

/* ───────────── Pasos del estado vacío ───────────── */

function Step({ n, done, title, text, action }: { n: number; done: boolean; title: string; text: string; action: ReactNode }) {
  return (
    <li className="flex items-start gap-3 rounded-xl bg-surface-2 p-3">
      <span
        className={cx(
          'flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-bold',
          done ? 'bg-ok/15 text-ok' : 'bg-accent/10 text-accent',
        )}
      >
        {done ? '✓' : n}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-ink">{title}</p>
        <p className="text-[13px] text-muted">{text}</p>
        <div className="mt-1">{action}</div>
      </div>
    </li>
  );
}

/* ───────────── Viabilidad ───────────── */

function Feasibility({ reports, preview, onGoals }: { reports: GoalReport[]; preview: boolean; onGoals: () => void }) {
  const problems = reports.filter((r) => r.status === 'impossible' || r.status === 'no_time').length;
  const tight = reports.filter((r) => r.status === 'tight').length;
  const [open, setOpen] = useState<boolean | null>(null);
  const expanded = open ?? (problems > 0 || tight > 0);
  if (reports.length === 0) return null;
  const summary =
    problems > 0
      ? { tone: 'danger' as const, text: problems === 1 ? '1 objetivo no cabe' : `${problems} objetivos no caben` }
      : tight > 0
        ? { tone: 'warn' as const, text: tight === 1 ? '1 muy ajustado' : `${tight} muy ajustados` }
        : { tone: 'ok' as const, text: 'Todo cabe' };
  return (
    <Card>
      <button type="button" className="flex min-h-10 w-full items-center gap-2 text-left" aria-expanded={expanded} onClick={() => setOpen(!expanded)}>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-ink">Viabilidad del plan</span>
          {preview && <span className="block text-xs text-faint">Vista previa: así quedaría al generarlo ahora.</span>}
        </span>
        <Badge tone={summary.tone}>{summary.text}</Badge>
        <ChevronDown className={cx('size-4 shrink-0 text-faint transition-transform', expanded && 'rotate-180')} />
      </button>
      {expanded && (
        <ul className="mt-3 space-y-3">
          {reports.map((r) => (
            <li key={`${r.kind}:${r.goalId}`} className="border-t border-line pt-3 first:border-t-0 first:pt-0">
              <div className="flex items-start justify-between gap-2">
                <p className="min-w-0 flex-1 truncate text-sm font-medium text-ink">
                  {r.kind === 'task' && <span className="text-muted">Tarea · </span>}
                  {r.title}
                </p>
                <ReportBadge status={r.status} />
              </div>
              <p className="mt-0.5 text-xs text-faint">
                {capitalize(friendlyDate(r.deadline))} · {countdownLabel(r.deadline).toLowerCase()}
              </p>
              <p className="mt-1.5 text-[13px] text-muted">{r.message}</p>
              {r.suggestion && <p className="mt-1 text-[13px] text-ink">{r.suggestion}</p>}
              {r.status !== 'done' && (
                <p className="tabular mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted">
                  <span>Necesario {fmtDuration(r.requiredMin)}</span>
                  <span>Planificado {fmtDuration(r.scheduledMin)}</span>
                  {r.unscheduledMin > 0 && <span className="font-medium text-danger">Sin encajar {fmtDuration(r.unscheduledMin)}</span>}
                  {r.trimmedMin > 0 && <span className="font-medium text-warn">Recortado {fmtDuration(r.trimmedMin)}</span>}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
      {expanded && (
        <button type="button" onClick={onGoals} className="mt-3 text-[13px] font-semibold text-accent hover:underline">
          Ver objetivos y temario
        </button>
      )}
    </Card>
  );
}

/* ───────────── Día ───────────── */

function DayCard({
  date,
  today,
  sessions,
  exams,
  configured,
  capacity,
  onTimerStarted,
}: {
  date: ISODate;
  today: ISODate;
  sessions: StudySession[];
  exams: Exam[];
  /** Minutos configurados en Disponibilidad (0 = día de descanso). */
  configured: number;
  /** Minutos realmente libres según el plan (descontando clases y eventos). */
  capacity: number | undefined;
  onTimerStarted: () => void;
}) {
  const planned = sessions.reduce((t, s) => t + s.durationMin, 0);
  const done = sessions.reduce((t, s) => t + doneMinutes(s), 0);
  const rest = configured === 0;
  const available = Math.max(capacity ?? configured, 0);
  const over = planned > Math.max(available, configured) + 5;
  const isToday = date === today;
  const n = diffDays(date, today);
  const label = n <= 1 ? `${relativeDay(date, today)} · ${fmtDate(date, "EEEE d 'de' MMMM")}` : capitalize(fmtDate(date, "EEEE d 'de' MMMM"));
  const add = () => openEditor({ kind: 'session', defaults: { date } });

  if (sessions.length === 0 && exams.length === 0) {
    return (
      <div className="flex min-h-11 items-center gap-2 rounded-2xl border border-dashed border-line px-4 py-1 text-[13px] text-muted">
        <span className={cx('min-w-0 flex-1 truncate', isToday && 'font-semibold text-ink')}>{label}</span>
        {rest ? (
          <Badge>
            <BedDouble className="size-3" /> Descanso
          </Badge>
        ) : (
          <span className="shrink-0 text-xs text-faint">Sin sesiones</span>
        )}
        <IconButton label={`Añadir sesión el ${fmtDate(date, "d 'de' MMMM")}`} size="sm" onClick={add}>
          <Plus className="size-4" />
        </IconButton>
      </div>
    );
  }

  return (
    <Card padded={false} className={cx(isToday && 'ring-1 ring-accent/30')}>
      <div className="px-4 pb-2 pt-3.5 sm:px-5">
        <div className="flex items-center gap-2">
          <h3 className={cx('min-w-0 flex-1 truncate text-sm font-semibold', isToday ? 'text-accent' : 'text-ink')}>{label}</h3>
          {rest && (
            <Badge>
              <BedDouble className="size-3" /> Descanso
            </Badge>
          )}
          <IconButton label={`Añadir sesión el ${fmtDate(date, "d 'de' MMMM")}`} size="sm" onClick={add}>
            <Plus className="size-4" />
          </IconButton>
        </div>
        {(planned > 0 || !rest) && (
          <div className="mt-1.5 flex items-center gap-3">
            <ProgressBar
              className="flex-1"
              value={available > 0 ? planned / available : planned > 0 ? 1 : 0}
              color={over ? 'var(--warn)' : undefined}
              height={5}
              label="Carga del día"
            />
            <span className={cx('tabular shrink-0 text-xs', over ? 'font-medium text-warn' : 'text-muted')}>
              {fmtDuration(planned)}
              {available > 0 ? ` de ${fmtDuration(available)}` : rest ? '' : ' · sin hueco libre'}
            </span>
          </div>
        )}
        {done > 0 && planned > 0 && <p className="tabular mt-1 text-xs text-ok">Hecho: {fmtDuration(done)}</p>}
      </div>
      {exams.length > 0 && (
        <ul className="space-y-1 px-4 pb-2 sm:px-5">
          {exams.map((e) => (
            <li key={e.id}>
              <button
                type="button"
                onClick={() => openEditor({ kind: 'exam', id: e.id })}
                className="flex min-h-9 w-full items-center gap-2 rounded-lg bg-danger/8 px-2.5 text-left text-[13px] font-medium text-danger"
              >
                <GraduationCap className="size-4 shrink-0" />
                <span className="truncate">
                  Examen{e.time ? ` a las ${e.time}` : ''}: {e.title || 'sin título'}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {sessions.length > 0 ? (
        <ul className="divide-y divide-line px-3 pb-1.5 sm:px-4">
          {sessions.map((s) => (
            <SessionRow key={s.id} session={s} onTimerStarted={onTimerStarted} />
          ))}
        </ul>
      ) : (
        <p className="flex items-center gap-2 px-4 pb-3.5 text-[13px] text-muted sm:px-5">
          <BookOpen className="size-3.5" /> Sin sesiones de estudio este día.
        </p>
      )}
    </Card>
  );
}
