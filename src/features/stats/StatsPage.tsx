import { useMemo, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  BookOpen,
  CalendarClock,
  ChartColumn,
  ChartLine,
  Clock,
  Flame,
  GraduationCap,
  Hourglass,
  ListTodo,
  RotateCcw,
  Target,
  Trophy,
} from 'lucide-react';
import { Button, Card, DateField, IconButton, Page, ProgressRing, SectionTitle, Segmented, Select, cx } from '@/components/ui';
import { addDaysISO, capitalize, fmtDate, fmtDuration, fmtNumeric, fmtShort } from '@/lib/dates';
import { fmtNum, fmtPct, pluralize } from '@/lib/format';
import { overallAverage } from '@/lib/grades';
import { TOPIC_STATUSES, syllabusProgress, topicStatusInfo } from '@/lib/labels';
import { sortSubjects, useActiveCourse } from '@/state/selectors';
import { useData } from '@/state/store';
import { openEditor } from '@/state/ui';
import type { ID, ISODate } from '@/types';
import { useToday } from '@/features/home/useToday';
import { ColumnChart } from './charts/ColumnChart';
import { LineChart, type LineSeries, type RefLine } from './charts/LineChart';
import { ChartCard, Legend, countTicks, gradeTicks, minuteTicks, type TableData } from './charts/base';
import { GroupedBars, HBarList, MeterList, SegmentedList, type GroupRow, type MeterRow } from './charts/lists';
import {
  GRANULARITY_LABEL,
  RANGE_PRESETS,
  TOPIC_ORDER,
  allowedGranularities,
  autoGranularity,
  completedByBucket,
  gradePoints,
  inRange,
  makeBuckets,
  planVsReal,
  rangeDays,
  resolveRange,
  runningAverage,
  studyByBucket,
  studyBySubject,
  studyStreak,
  studySummary,
  subjectGrades,
  syllabusRows,
  taskStats,
  type Granularity,
  type RangePreset,
} from './compute';
import './viz.css';

const NO_SUBJECT_COLOR = 'var(--viz-mute)';
const ACCENT = 'var(--accent)';

function Kpi({ icon, label, value, hint }: { icon: ReactNode; label: string; value: string; hint: string }) {
  return (
    <Card className="min-w-0">
      <div className="mb-2 flex items-center gap-2 text-muted">
        <span className="[&>svg]:size-4">{icon}</span>
        <span className="truncate text-[13px]">{label}</span>
      </div>
      <p className="truncate text-2xl font-semibold leading-tight text-ink">{value}</p>
      <p className="mt-1 truncate text-xs text-faint">{hint}</p>
    </Card>
  );
}

function StatLine({ label, value, tone }: { label: string; value: string; tone?: 'danger' | 'ok' | 'warn' }) {
  return (
    <div className="flex items-baseline justify-between gap-3 text-[13px]">
      <dt className="min-w-0 truncate text-muted">{label}</dt>
      <dd
        className={cx(
          'tabular shrink-0 font-semibold',
          tone === 'danger' ? 'text-danger' : tone === 'ok' ? 'text-ok' : tone === 'warn' ? 'text-warn' : 'text-ink',
        )}
      >
        {value}
      </dd>
    </div>
  );
}

const isPreset = (v: string | null): v is RangePreset => RANGE_PRESETS.some((p) => p.id === v);
const isGranularity = (v: string | null): v is Granularity => v === 'day' || v === 'week' || v === 'month';
const isDate = (v: string | null): v is ISODate => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v);

export default function StatsPage() {
  const today = useToday();
  const courses = useData((s) => s.courses);
  const allSubjects = useData((s) => s.subjects);
  const allTasks = useData((s) => s.tasks);
  const allLogs = useData((s) => s.logs);
  const allSessions = useData((s) => s.sessions);
  const grades = useData((s) => s.grades);
  const activeCourse = useActiveCourse();
  const [params, setParams] = useSearchParams();

  const setParam = (patch: Record<string, string | null>) => {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [k, v] of Object.entries(patch)) {
          if (v === null || v === '') next.delete(k);
          else next.set(k, v);
        }
        return next;
      },
      { replace: true },
    );
  };

  /* ───────────── Filtros ───────────── */

  const course = courses.find((c) => c.id === params.get('curso')) ?? activeCourse;
  const preset: RangePreset = isPreset(params.get('periodo')) ? (params.get('periodo') as RangePreset) : 'course';
  const customFrom = isDate(params.get('desde')) ? (params.get('desde') as ISODate) : null;
  const customTo = isDate(params.get('hasta')) ? (params.get('hasta') as ISODate) : null;

  const courseSubjects = useMemo(
    () => sortSubjects(allSubjects.filter((s) => s.courseId === course?.id)),
    [allSubjects, course?.id],
  );
  const activeSubjects = useMemo(() => courseSubjects.filter((s) => !s.archived), [courseSubjects]);
  const subject = courseSubjects.find((s) => s.id === params.get('asignatura')) ?? null;
  const period = course?.periods.find((p) => p.id === params.get('ev')) ?? null;
  const gradeMode: 'global' | 'subjects' = params.get('notas') === 'asignaturas' ? 'subjects' : 'global';

  const range = useMemo(
    () => resolveRange(preset, today, course, { from: customFrom, to: customTo }),
    [preset, today, course, customFrom, customTo],
  );
  const allowed = allowedGranularities(range);
  const wanted = params.get('agrupar');
  const granularity: Granularity = isGranularity(wanted) && allowed.includes(wanted) ? wanted : autoGranularity(range);
  const buckets = useMemo(() => makeBuckets(range, granularity), [range, granularity]);
  const gLabel = GRANULARITY_LABEL[granularity];
  const days = rangeDays(range);
  const rangeLabel = `${capitalize(fmtShort(range.from, today))} – ${fmtShort(range.to, today)}`;
  const filtered = preset !== 'course' || !!subject || !!period || isGranularity(wanted) || course?.id !== activeCourse?.id;

  /* ───────────── Datos filtrados ───────────── */

  const subjectById = useMemo(() => new Map(allSubjects.map((s) => [s.id, s])), [allSubjects]);

  const scoped = useMemo(() => {
    // Con una asignatura elegida solo cuenta lo suyo. Con «todas», cuenta lo del
    // curso seleccionado y lo que no tiene asignatura.
    const single = courses.length <= 1;
    const ids = new Set(courseSubjects.map((s) => s.id));
    const match = (sid: ID | null) => (subject ? sid === subject.id : single || sid === null || ids.has(sid));
    return {
      logs: allLogs.filter((l) => match(l.subjectId) && l.minutes > 0),
      sessions: allSessions.filter((s) => match(s.subjectId)),
      tasks: allTasks.filter((t) => match(t.subjectId)),
    };
  }, [allLogs, allSessions, allTasks, courseSubjects, courses.length, subject]);

  const study = useMemo(() => {
    const logsInRange = scoped.logs.filter((l) => inRange(l.date, range));
    const summary = studySummary(scoped.logs, range, today);
    const prevRange = { from: addDaysISO(range.from, -days), to: addDaysISO(range.from, -1) };
    const previous = scoped.logs.filter((l) => inRange(l.date, prevRange)).reduce((t, l) => t + l.minutes, 0);
    return {
      summary,
      previous,
      streak: studyStreak(scoped.logs, today),
      perBucket: studyByBucket(scoped.logs, buckets),
      bySubject: studyBySubject(logsInRange),
      plan: planVsReal(scoped.sessions, scoped.logs, buckets),
    };
  }, [scoped, range, today, days, buckets]);

  const tasks = useMemo(
    () => ({ stats: taskStats(scoped.tasks, range, today), perBucket: completedByBucket(scoped.tasks, buckets) }),
    [scoped.tasks, range, today, buckets],
  );

  const gradeSubjects = subject ? [subject] : activeSubjects;
  const points = useMemo(
    () => (course ? gradePoints(course, gradeSubjects, grades, { periodId: period?.id ?? null, range }) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [course, subject, activeSubjects, grades, period?.id, range],
  );
  const sGrades = useMemo(
    () => (course ? subjectGrades(course, gradeSubjects, grades) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [course, subject, activeSubjects, grades],
  );
  const overall = useMemo(() => (course ? overallAverage(course, allSubjects, grades) : null), [course, allSubjects, grades]);
  const syllabus = useMemo(() => syllabusRows(gradeSubjects), [subject, activeSubjects]); // eslint-disable-line react-hooks/exhaustive-deps

  const scaleMax = course?.scaleMax ?? 10;
  const passMark = course?.passMark ?? 5;
  const decimals = course?.rounding.decimals ?? 2;
  const fmtGrade = (v: number | null) => (v === null ? '—' : fmtNum(v, decimals));
  const mainColor = subject?.color ?? ACCENT;
  const categories = buckets.map((b) => ({ key: b.key, label: b.label, title: b.title }));
  const scopeText = subject ? subject.name : 'todas las asignaturas';

  /* ───────────── Tiempo de estudio ───────────── */

  const { summary, streak } = study;
  const deltaPrev = summary.total - study.previous;
  const hoursTable: TableData = {
    caption: `Tiempo de estudio ${gLabel.by}`,
    head: [capitalize(gLabel.singular), 'Tiempo de estudio'],
    rows: buckets.map((b, i) => [b.title, fmtDuration(study.perBucket[i])]),
  };

  const subjectTotal = study.bySubject.reduce((t, r) => t + r.minutes, 0);
  const subjectRows = study.bySubject.map((r) => {
    const s = r.subjectId ? subjectById.get(r.subjectId) : undefined;
    return {
      key: r.subjectId ?? 'none',
      label: s?.name ?? 'Sin asignatura',
      value: r.minutes,
      display: fmtDuration(r.minutes),
      color: s?.color ?? NO_SUBJECT_COLOR,
      hint: fmtPct(subjectTotal > 0 ? (r.minutes / subjectTotal) * 100 : 0, 0),
    };
  });

  const plan = study.plan;
  const planHasData = plan.totalPlanned > 0 || plan.totalReal > 0;
  const planRatio = plan.totalPlanned > 0 ? Math.min(1, plan.doneInSessions / plan.totalPlanned) : 0;

  /* ───────────── Notas ───────────── */

  const lineSeries: LineSeries[] = useMemo(() => {
    if (points.length === 0) return [];
    if (subject) {
      return [
        {
          key: subject.id,
          label: subject.name,
          color: subject.color,
          points: points.map((p) => ({ date: p.date, value: p.value, label: p.name })),
        },
      ];
    }
    if (gradeMode === 'subjects') {
      return activeSubjects
        .map((s) => ({
          key: s.id,
          label: s.name,
          color: s.color,
          points: points.filter((p) => p.subjectId === s.id).map((p) => ({ date: p.date, value: p.value, label: p.name })),
        }))
        .filter((s) => s.points.length > 0);
    }
    return [
      {
        key: 'notes',
        label: 'Cada nota',
        color: NO_SUBJECT_COLOR,
        mode: 'dots' as const,
        points: points.map((p) => ({
          date: p.date,
          value: p.value,
          label: `${subjectById.get(p.subjectId)?.name ?? ''} · ${p.name}`,
        })),
      },
      {
        key: 'avg',
        label: 'Media acumulada',
        color: ACCENT,
        points: runningAverage(points).map((p) => ({ date: p.date, value: p.value, label: 'Media acumulada' })),
      },
    ];
  }, [points, subject, gradeMode, activeSubjects, subjectById]);

  const refLines: RefLine[] = [{ value: passMark, label: `Aprobado · ${fmtNum(passMark, 2, true)}` }];
  if (subject?.targetGrade !== null && subject?.targetGrade !== undefined && Math.abs(subject.targetGrade - passMark) > scaleMax * 0.06) {
    refLines.push({ value: subject.targetGrade, label: `Objetivo · ${fmtNum(subject.targetGrade, 2, true)}` });
  }

  const running = useMemo(() => runningAverage(points), [points]);
  const pointsTable: TableData = {
    caption: 'Notas calificadas',
    head: ['Fecha', 'Asignatura', 'Prueba', `Nota (sobre ${fmtNum(scaleMax, 2, true)})`, ...(subject || gradeMode === 'subjects' ? [] : ['Media acumulada'])],
    rows: points.map((p) => [
      fmtNumeric(p.date),
      subjectById.get(p.subjectId)?.name ?? '',
      p.name,
      fmtNum(p.value, 2),
      ...(subject || gradeMode === 'subjects' ? [] : [fmtNum(running.find((r) => r.date === p.date)?.value ?? null, 2)]),
    ]),
  };

  // Evaluaciones con alguna nota (como mucho cinco: es lo que admite la rampa de color).
  const shownPeriods = useMemo(() => {
    if (!course) return [];
    const withData = course.periods
      .map((p, index) => ({ period: p, index }))
      .filter(({ period: p }) => sGrades.some((g) => g.periods[p.id]?.grade !== null && g.periods[p.id]?.grade !== undefined));
    const limited = withData.slice(-5).map((x, slot) => ({ ...x, color: `var(--viz-ord-${slot + 1})` }));
    return period ? limited.filter((x) => x.period.id === period.id) : limited;
  }, [course, sGrades, period]);

  const comparisonRows: GroupRow[] = sGrades
    .filter((g) => shownPeriods.some((x) => g.periods[x.period.id]?.grade !== null && g.periods[x.period.id]?.grade !== undefined))
    .map((g) => ({
      key: g.subject.id,
      label: g.subject.name || 'Sin nombre',
      color: g.subject.color,
      trailing: (
        <>
          Curso: <strong className="tabular font-semibold text-ink">{fmtGrade(g.course)}</strong>
        </>
      ),
      bars: shownPeriods.map((x) => {
        const v = g.periods[x.period.id]?.grade ?? null;
        return { key: x.period.id, label: x.period.name, value: v, display: fmtGrade(v), color: x.color };
      }),
    }));

  const comparisonTable: TableData = {
    caption: 'Nota de cada evaluación por asignatura',
    head: ['Asignatura', ...shownPeriods.map((x) => x.period.name), 'Curso'],
    rows: comparisonRows.map((r) => {
      const g = sGrades.find((x) => x.subject.id === r.key);
      return [r.label, ...r.bars.map((b) => b.display), fmtGrade(g?.course ?? null)];
    }),
  };

  // Objetivos: nota (del curso o de la evaluación elegida) frente al objetivo de cada asignatura.
  const meterRows: MeterRow[] = sGrades.map((g) => {
    const value = period ? (g.periods[period.id]?.grade ?? null) : g.course;
    const target = g.subject.targetGrade;
    let status: MeterRow['status'] = 'none';
    let statusLabel = 'Sin objetivo de nota';
    if (value === null) {
      status = 'nodata';
      statusLabel = target !== null ? 'Aún sin notas' : 'Aún sin notas ni objetivo';
    } else if (target !== null) {
      const diff = value - target;
      status = diff >= -1e-9 ? 'met' : 'below';
      statusLabel =
        status === 'met'
          ? diff < 0.005
            ? 'Objetivo cumplido'
            : `Objetivo cumplido (+${fmtNum(diff, 2, true)})`
          : `Faltan ${fmtNum(-diff, 2, true)} para el objetivo`;
    }
    return {
      key: g.subject.id,
      label: g.subject.name || 'Sin nombre',
      color: g.subject.color,
      value,
      display: fmtGrade(value),
      target,
      targetDisplay: target !== null ? fmtNum(target, 2, true) : '',
      status,
      statusLabel,
    };
  });
  const withTarget = meterRows.filter((r) => r.status === 'met' || r.status === 'below');
  const met = withTarget.filter((r) => r.status === 'met').length;
  const gradedRows = meterRows.filter((r) => r.value !== null);
  const heroAverage = subject
    ? (gradedRows[0]?.value ?? null)
    : period
      ? gradedRows.length > 0
        ? gradedRows.reduce((t, r) => t + (r.value as number), 0) / gradedRows.length
        : null
      : (overall?.average ?? null);
  const heroLabel = subject
    ? period
      ? `${subject.name} · ${period.name}`
      : `${subject.name} · nota del curso`
    : period
      ? `Media de ${period.name.toLowerCase()} (sin ponderar)`
      : overall?.weightedByCredits
        ? 'Media del curso, ponderada por créditos'
        : 'Media del curso';
  const metersTable: TableData = {
    caption: 'Nota y objetivo por asignatura',
    head: ['Asignatura', 'Nota', 'Objetivo', 'Estado'],
    rows: meterRows.map((r) => [r.label, r.display, r.target !== null ? r.targetDisplay : '—', r.statusLabel]),
  };

  /* ───────────── Temario ───────────── */

  const syllabusTotalTopics = syllabus.reduce((t, r) => t + r.total, 0);
  const syllabusOverall =
    syllabusTotalTopics > 0 ? syllabus.reduce((t, r) => t + syllabusProgress(r.subject) * r.total, 0) / syllabusTotalTopics : 0;
  const syllabusLegend = TOPIC_ORDER.map((id) => ({ label: topicStatusInfo(id).label, color: topicStatusInfo(id).color }));
  const syllabusTable: TableData = {
    caption: 'Temas por estado y asignatura',
    head: ['Asignatura', ...TOPIC_ORDER.map((id) => topicStatusInfo(id).label), 'Temas', 'Progreso'],
    rows: syllabus.map((r) => [
      r.subject.name,
      ...TOPIC_ORDER.map((id) => r.counts[id]),
      r.total,
      fmtPct(syllabusProgress(r.subject) * 100, 0),
    ]),
  };

  const resetFilters = () => setParams(new URLSearchParams(), { replace: true });

  /* ───────────── Interfaz ───────────── */

  const toolbar = (
    <div className="space-y-2.5">
      <div className="flex items-center gap-2">
        <Segmented
          ariaLabel="Periodo de tiempo"
          value={preset}
          onChange={(v) => setParam({ periodo: v === 'course' ? null : v })}
          options={RANGE_PRESETS.map((p) => ({ value: p.id, label: p.label }))}
        />
        {filtered && (
          <IconButton label="Restablecer los filtros" onClick={resetFilters} className="shrink-0">
            <RotateCcw className="size-4" />
          </IconButton>
        )}
      </div>
      {preset === 'custom' && (
        <div className="grid max-w-md grid-cols-2 gap-2">
          <DateField
            value={range.from}
            onChange={(d) => setParam({ desde: d })}
            clearable={false}
            max={range.to}
            placeholder="Desde"
          />
          <DateField value={range.to} onChange={(d) => setParam({ hasta: d })} clearable={false} min={range.from} placeholder="Hasta" />
        </div>
      )}
      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
        <Select
          aria-label="Asignatura"
          className="sm:w-56"
          value={subject?.id ?? ''}
          onChange={(e) => setParam({ asignatura: e.target.value || null })}
        >
          <option value="">Todas las asignaturas</option>
          {courseSubjects.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name || 'Sin nombre'}
              {s.archived ? ' (archivada)' : ''}
            </option>
          ))}
        </Select>
        <Select aria-label="Evaluación" className="sm:w-48" value={period?.id ?? ''} onChange={(e) => setParam({ ev: e.target.value || null })}>
          <option value="">Todas las evaluaciones</option>
          {(course?.periods ?? []).map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </Select>
        {courses.length > 1 && (
          <Select
            aria-label="Curso"
            className="sm:w-44"
            value={course?.id ?? ''}
            onChange={(e) => setParam({ curso: e.target.value === activeCourse?.id ? null : e.target.value, asignatura: null, ev: null })}
          >
            {[...courses]
              .sort((a, b) => b.startDate.localeCompare(a.startDate))
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
          </Select>
        )}
        <Select
          aria-label="Agrupar el tiempo"
          className="sm:w-44"
          value={isGranularity(wanted) && allowed.includes(wanted) ? wanted : ''}
          onChange={(e) => setParam({ agrupar: e.target.value || null })}
        >
          <option value="">Agrupar: automático</option>
          {allowed.map((g) => (
            <option key={g} value={g}>
              Agrupar {GRANULARITY_LABEL[g].by}
            </option>
          ))}
        </Select>
      </div>
    </div>
  );

  return (
    <Page title="Estadísticas" subtitle={`${rangeLabel} · ${capitalize(scopeText)}`} toolbar={toolbar} width="wide">
      {/* ── Cifras clave ── */}
      <section aria-label="Cifras clave del periodo" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi
          icon={<Clock />}
          label="Tiempo de estudio"
          value={fmtDuration(summary.total)}
          hint={
            study.previous > 0
              ? deltaPrev === 0
                ? `Igual que en los ${days} días anteriores`
                : `${deltaPrev > 0 ? '▲' : '▼'} ${fmtDuration(Math.abs(deltaPrev))} ${deltaPrev > 0 ? 'más' : 'menos'} que en los ${days} días anteriores`
              : `${pluralize(summary.activeDays, 'día', 'días')} con estudio`
          }
        />
        <Kpi
          icon={<Hourglass />}
          label="Media diaria"
          value={fmtDuration(summary.dailyAverage)}
          hint={summary.elapsedDays > 0 ? `en ${pluralize(summary.elapsedDays, 'día', 'días')} del periodo` : 'El periodo aún no ha empezado'}
        />
        <Kpi
          icon={<Flame />}
          label="Racha actual"
          value={pluralize(streak.current, 'día', 'días')}
          hint={streak.best > 0 ? `Mejor racha: ${pluralize(streak.best, 'día', 'días')}` : 'Estudia hoy para empezar una'}
        />
        <Kpi
          icon={<Trophy />}
          label="Mejor día"
          value={summary.best ? fmtDuration(summary.best.minutes) : '—'}
          hint={summary.best ? capitalize(fmtDate(summary.best.date, "EEEE d 'de' MMMM")) : 'Sin tiempo registrado'}
        />
      </section>

      {/* ── Estudio ── */}
      <SectionTitle className="mt-7">Estudio · {rangeLabel}</SectionTitle>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ChartCard
          title={`Tiempo de estudio ${gLabel.by}`}
          subtitle={`Tiempo real registrado con el temporizador, a mano o al completar sesiones · ${scopeText}`}
          table={hoursTable}
          empty={
            summary.total === 0
              ? {
                  icon: <Clock />,
                  title: 'Sin tiempo de estudio en este periodo',
                  description: 'Usa el temporizador o marca sesiones como hechas y aquí verás cuánto estudias.',
                  action: (
                    <Link
                      to="/planificador?tab=temporizador"
                      className="inline-flex h-8 items-center rounded-lg bg-accent/10 px-2.5 text-[13px] font-medium text-accent hover:bg-accent/15"
                    >
                      Abrir el temporizador
                    </Link>
                  ),
                }
              : null
          }
        >
          <ColumnChart
            ariaLabel={`Tiempo de estudio ${gLabel.by}`}
            categories={categories}
            series={[{ key: 'study', label: 'Tiempo de estudio', color: mainColor, values: study.perBucket }]}
            ticks={minuteTicks(Math.max(0, ...study.perBucket))}
            formatValue={fmtDuration}
          />
        </ChartCard>

        <ChartCard
          title="Tiempo de estudio por asignatura"
          subtitle="Reparto del tiempo real del periodo, de más a menos"
          table={{
            caption: 'Tiempo de estudio por asignatura',
            head: ['Asignatura', 'Tiempo', 'Porcentaje'],
            rows: subjectRows.map((r) => [r.label, r.display, r.hint]),
          }}
          empty={
            subjectRows.length === 0
              ? { icon: <BookOpen />, title: 'Sin datos por asignatura', description: 'Elige la asignatura al iniciar el temporizador para ver el reparto.' }
              : null
          }
        >
          <HBarList ariaLabel="Tiempo de estudio por asignatura" rows={subjectRows} max={Math.max(1, ...subjectRows.map((r) => r.value))} />
        </ChartCard>

        <ChartCard
          className="lg:col-span-2"
          title={`Planificado frente a real ${gLabel.by}`}
          subtitle="Duración de las sesiones del planificador frente al tiempo de estudio registrado"
          legend={[
            { label: 'Planificado', color: NO_SUBJECT_COLOR },
            { label: 'Real', color: mainColor },
          ]}
          table={{
            caption: `Tiempo planificado y real ${gLabel.by}`,
            head: [capitalize(gLabel.singular), 'Planificado', 'Real'],
            rows: buckets.map((b, i) => [b.title, fmtDuration(plan.planned[i]), fmtDuration(plan.real[i])]),
          }}
          empty={
            !planHasData
              ? {
                  icon: <CalendarClock />,
                  title: 'Sin sesiones ni tiempo registrado',
                  description: 'Cuando planifiques sesiones de estudio podrás comparar el plan con lo que estudias de verdad.',
                  action: (
                    <Link
                      to="/planificador"
                      className="inline-flex h-8 items-center rounded-lg bg-accent/10 px-2.5 text-[13px] font-medium text-accent hover:bg-accent/15"
                    >
                      Ir al planificador
                    </Link>
                  ),
                }
              : null
          }
        >
          <div className="grid items-center gap-5 md:grid-cols-[minmax(0,1fr)_15rem]">
            <ColumnChart
              ariaLabel={`Tiempo planificado frente a real ${gLabel.by}`}
              categories={categories}
              series={[
                { key: 'planned', label: 'Planificado', color: NO_SUBJECT_COLOR, values: plan.planned },
                { key: 'real', label: 'Real', color: mainColor, values: plan.real },
              ]}
              ticks={minuteTicks(Math.max(0, ...plan.planned, ...plan.real))}
              formatValue={fmtDuration}
            />
            <div className="flex items-center gap-4 md:flex-col md:items-stretch md:gap-3">
              <div className="flex shrink-0 justify-center">
                <ProgressRing
                  value={planRatio}
                  size={96}
                  stroke={9}
                  color={mainColor}
                  label={`Plan completado: ${Math.round(planRatio * 100)} %`}
                >
                  <span className="text-lg font-semibold leading-none text-ink">{Math.round(planRatio * 100)}%</span>
                  <span className="mt-0.5 text-[10px] text-muted">del plan</span>
                </ProgressRing>
              </div>
              <dl className="min-w-0 flex-1 space-y-1.5">
                <StatLine label="Planificado" value={fmtDuration(plan.totalPlanned)} />
                <StatLine label="Hecho de lo planificado" value={fmtDuration(plan.doneInSessions)} />
                <StatLine label="Tiempo real total" value={fmtDuration(plan.totalReal)} />
              </dl>
            </div>
          </div>
        </ChartCard>
      </div>

      {/* ── Tareas ── */}
      <SectionTitle className="mt-7">Tareas · {rangeLabel}</SectionTitle>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ChartCard
          title="Tareas completadas"
          subtitle="Tareas con fecha límite en el periodo (o creadas en él, si no tienen fecha)"
          table={{
            caption: 'Resumen de tareas del periodo',
            head: ['Dato', 'Valor'],
            rows: [
              ['Tareas del periodo', tasks.stats.total],
              ['Completadas', tasks.stats.done],
              ['Pendientes', tasks.stats.pending],
              ['Pendientes atrasadas', tasks.stats.overdue],
              ['Completadas a tiempo', tasks.stats.onTime],
              ['Completadas con retraso', tasks.stats.late],
              ['Porcentaje completado', fmtPct(tasks.stats.rate * 100, 0)],
            ],
          }}
          empty={
            tasks.stats.total === 0
              ? {
                  icon: <ListTodo />,
                  title: 'Sin tareas en este periodo',
                  description: 'Las tareas con fecha límite dentro del periodo aparecerán aquí.',
                  action: (
                    <Button size="sm" variant="soft" onClick={() => openEditor({ kind: 'task', defaults: { dueDate: today, subjectId: subject?.id ?? null } })}>
                      Añadir tarea
                    </Button>
                  ),
                }
              : null
          }
        >
          <div className="flex items-center gap-5">
            <ProgressRing
              value={tasks.stats.rate}
              size={112}
              stroke={10}
              color={mainColor}
              label={`Tareas completadas: ${Math.round(tasks.stats.rate * 100)} %`}
            >
              <span className="text-2xl font-semibold leading-none text-ink">{Math.round(tasks.stats.rate * 100)}%</span>
              <span className="mt-1 text-[11px] text-muted">completadas</span>
            </ProgressRing>
            <dl className="min-w-0 flex-1 space-y-1.5">
              <StatLine label="Completadas" value={`${tasks.stats.done} de ${tasks.stats.total}`} />
              <StatLine label="Pendientes" value={String(tasks.stats.pending)} />
              <StatLine label="Atrasadas" value={String(tasks.stats.overdue)} tone={tasks.stats.overdue > 0 ? 'danger' : undefined} />
              <StatLine label="Hechas a tiempo" value={String(tasks.stats.onTime)} tone={tasks.stats.onTime > 0 ? 'ok' : undefined} />
              <StatLine label="Hechas con retraso" value={String(tasks.stats.late)} tone={tasks.stats.late > 0 ? 'warn' : undefined} />
            </dl>
          </div>
        </ChartCard>

        <ChartCard
          title={`Tareas completadas ${gLabel.by}`}
          subtitle="Según el día en que se marcaron como hechas"
          table={{
            caption: `Tareas completadas ${gLabel.by}`,
            head: [capitalize(gLabel.singular), 'Completadas'],
            rows: buckets.map((b, i) => [b.title, tasks.perBucket[i]]),
          }}
          empty={
            tasks.perBucket.every((n) => n === 0)
              ? { icon: <ListTodo />, title: 'Ninguna tarea completada en este periodo', description: 'Al completar tareas verás aquí tu ritmo.' }
              : null
          }
        >
          <ColumnChart
            ariaLabel={`Tareas completadas ${gLabel.by}`}
            categories={categories}
            series={[{ key: 'done', label: 'Completadas', color: mainColor, values: tasks.perBucket }]}
            ticks={countTicks(Math.max(0, ...tasks.perBucket))}
            formatValue={(v) => pluralize(v, 'tarea', 'tareas')}
          />
        </ChartCard>
      </div>

      {/* ── Notas ── */}
      <SectionTitle className="mt-7">
        Notas · {course?.name ?? 'Curso'}
        {period ? ` · ${period.name}` : ''}
      </SectionTitle>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ChartCard
          className="lg:col-span-2"
          title="Evolución de las notas"
          subtitle={`Notas calificadas con fecha entre el ${fmtNumeric(range.from)} y el ${fmtNumeric(range.to)}, en la escala del curso (0–${fmtNum(scaleMax, 2, true)})`}
          legend={lineSeries.map((s) => ({ label: s.label, color: s.color, shape: s.mode === 'dots' ? ('dot' as const) : ('line' as const) }))}
          table={pointsTable}
          empty={
            points.length === 0
              ? {
                  icon: <ChartLine />,
                  title: 'Sin notas en este periodo',
                  description: 'Las notas ya calificadas y con fecha aparecerán aquí en orden cronológico. Prueba con el periodo «Curso».',
                  action:
                    activeSubjects.length > 0 ? (
                      <Button size="sm" variant="soft" onClick={() => openEditor({ kind: 'grade', defaults: subject ? { subjectId: subject.id } : undefined })}>
                        Añadir nota
                      </Button>
                    ) : undefined,
                }
              : null
          }
        >
          {!subject && (
            <div className="mb-3">
              <Segmented
                size="sm"
                ariaLabel="Cómo ver la evolución"
                value={gradeMode}
                onChange={(v) => setParam({ notas: v === 'subjects' ? 'asignaturas' : null })}
                options={[
                  { value: 'global', label: 'Global' },
                  { value: 'subjects', label: 'Por asignatura' },
                ]}
              />
            </div>
          )}
          <LineChart
            ariaLabel="Evolución de las notas"
            series={lineSeries}
            ticks={gradeTicks(scaleMax)}
            refLines={refLines}
            formatValue={(v) => fmtNum(v, 2)}
            height={220}
          />
          {!subject && gradeMode === 'global' && (
            <p className="mt-2 text-xs text-faint">
              La media acumulada es la media simple de las notas hasta cada fecha; la media oficial, con sus ponderaciones, está en Notas.
            </p>
          )}
        </ChartCard>

        <ChartCard
          title="Comparación entre evaluaciones"
          subtitle="Nota provisional de cada evaluación (solo cuenta lo ya calificado)"
          table={comparisonTable}
          empty={
            comparisonRows.length === 0
              ? {
                  icon: <ChartColumn />,
                  title: 'Sin notas que comparar',
                  description: 'Cuando haya notas en alguna evaluación, podrás compararlas por asignatura.',
                }
              : null
          }
        >
          {shownPeriods.length > 1 && (
            <Legend className="mb-3" items={shownPeriods.map((x) => ({ label: x.period.name, color: x.color }))} />
          )}
          <GroupedBars
            ariaLabel="Nota de cada evaluación por asignatura"
            rows={comparisonRows}
            max={scaleMax}
            mark={{ value: passMark, label: `Aprobado (${fmtNum(passMark, 2, true)})` }}
          />
        </ChartCard>

        <ChartCard
          title="Media y cumplimiento de objetivos"
          subtitle={period ? `Nota de ${period.name.toLowerCase()} frente al objetivo de cada asignatura` : 'Nota del curso frente al objetivo de cada asignatura'}
          table={metersTable}
          empty={
            meterRows.length === 0
              ? {
                  icon: <GraduationCap />,
                  title: 'Aún no hay asignaturas',
                  description: 'Crea tus asignaturas y ponles una nota objetivo para seguir su cumplimiento.',
                  action: (
                    <Button size="sm" variant="soft" onClick={() => openEditor({ kind: 'subject' })}>
                      Crear asignatura
                    </Button>
                  ),
                }
              : null
          }
        >
          <div className="mb-4 flex flex-wrap items-end gap-x-5 gap-y-2">
            <div>
              <p className="text-[40px] font-bold leading-none tracking-tight text-ink">{fmtGrade(heroAverage)}</p>
              <p className="mt-1 text-xs text-muted">{heroLabel}</p>
            </div>
            {withTarget.length > 0 && (
              <p className="inline-flex items-center gap-1.5 pb-0.5 text-[13px] text-muted">
                <Target className="size-4 text-faint" aria-hidden />
                <span>
                  <strong className="font-semibold text-ink">
                    {met} de {withTarget.length}
                  </strong>{' '}
                  {withTarget.length === 1 ? 'objetivo cumplido' : 'objetivos cumplidos'}
                </span>
              </p>
            )}
          </div>
          <MeterList ariaLabel="Nota frente al objetivo por asignatura" rows={meterRows} max={scaleMax} />
          <p className="mt-3 flex items-center gap-1.5 text-xs text-faint">
            <span className="inline-block h-3 w-0.5 rounded-full bg-ink" aria-hidden />
            La marca vertical es la nota objetivo.
          </p>
        </ChartCard>
      </div>

      {/* ── Temario ── */}
      <SectionTitle className="mt-7">Temario · {course?.name ?? 'Curso'}</SectionTitle>
      <ChartCard
        title="Progreso del temario"
        subtitle="Temas de cada asignatura según su estado actual"
        legend={syllabusLegend}
        table={syllabusTable}
        empty={
          syllabus.length === 0
            ? {
                icon: <BookOpen />,
                title: 'Sin temario',
                description: 'Añade los temas de tus asignaturas para seguir cuánto llevas estudiado.',
                action: (
                  <Link
                    to={subject ? `/asignaturas/${subject.id}?tab=temario` : '/asignaturas'}
                    className="inline-flex h-8 items-center rounded-lg bg-accent/10 px-2.5 text-[13px] font-medium text-accent hover:bg-accent/15"
                  >
                    Ir a asignaturas
                  </Link>
                ),
              }
            : null
        }
      >
        <div className="grid items-center gap-5 md:grid-cols-[11rem_minmax(0,1fr)]">
          <div className="flex items-center gap-4 md:flex-col md:gap-2 md:text-center">
            <ProgressRing value={syllabusOverall} size={104} stroke={10} label={`Progreso del temario: ${Math.round(syllabusOverall * 100)} %`}>
              <span className="text-2xl font-semibold leading-none text-ink">{Math.round(syllabusOverall * 100)}%</span>
            </ProgressRing>
            <p className="text-xs text-muted">
              Progreso global
              <br />
              {pluralize(syllabusTotalTopics, 'tema', 'temas')} en {pluralize(syllabus.length, 'asignatura', 'asignaturas')}
            </p>
          </div>
          <SegmentedList
            ariaLabel="Progreso del temario por asignatura"
            rows={syllabus.map((r) => ({
              key: r.subject.id,
              label: r.subject.name || 'Sin nombre',
              color: r.subject.color,
              total: r.total,
              trailing: `${Math.round(syllabusProgress(r.subject) * 100)} % · ${pluralize(r.total, 'tema', 'temas')}`,
              segments: TOPIC_ORDER.map((id) => ({
                key: id,
                label: topicStatusInfo(id).label,
                color: topicStatusInfo(id).color,
                count: r.counts[id],
              })),
            }))}
          />
        </div>
        <p className="mt-3 text-xs text-faint">
          Un tema «{topicStatusInfo('in_progress').label.toLowerCase()}» cuenta la mitad y uno «
          {topicStatusInfo('needs_review').label.toLowerCase()}», tres cuartos.
        </p>
      </ChartCard>

      {/* Referencia de estados para lectores de pantalla y pruebas */}
      <span className="sr-only">{TOPIC_STATUSES.length} estados de tema</span>
    </Page>
  );
}
