import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ChevronRight, Download, GraduationCap, Plus, Target, TriangleAlert } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Page,
  ProgressRing,
  SectionTitle,
  Select,
  SubjectAvatar,
  cx,
} from '@/components/ui';
import { exportGradesCSV } from '@/lib/exporters';
import { fmtNum, pluralize } from '@/lib/format';
import { gradeContext, gradingWarnings, summarizeCourse, type CourseSummary, type GradeWarning } from '@/lib/grades';
import { setActiveCourse } from '@/state/actions';
import { useActiveCourse, useCourseSubjects, useOverallAverage } from '@/state/selectors';
import { useData } from '@/state/store';
import { openEditor, toast } from '@/state/ui';
import type { Course, Subject } from '@/types';
import { GradeNumber, fmtGrade, gradeColorVar, isPass, shortPeriodName, shownGrade } from './shared';

interface Row {
  subject: Subject;
  summary: CourseSummary;
  warnings: GradeWarning[];
}

export default function GradesPage() {
  const course = useActiveCourse();
  const courses = useData((s) => s.courses);
  const grades = useData((s) => s.grades);
  const subjects = useCourseSubjects();
  const overall = useOverallAverage();
  const navigate = useNavigate();
  const [exporting, setExporting] = useState(false);

  const rows: Row[] = useMemo(() => {
    if (!course) return [];
    return subjects.map((subject) => {
      const ctx = gradeContext(course, subject, grades);
      return { subject, summary: summarizeCourse(ctx), warnings: gradingWarnings(ctx) };
    });
  }, [course, subjects, grades]);

  if (!course) {
    return (
      <Page title="Notas">
        <EmptyState
          icon={<GraduationCap />}
          title="No hay ningún curso"
          description="Crea un curso académico en Ajustes para empezar a apuntar tus notas."
          action={
            <Button variant="primary" onClick={() => navigate('/ajustes?seccion=curso')}>
              Ir a Ajustes
            </Button>
          }
        />
      </Page>
    );
  }

  const doExport = async () => {
    setExporting(true);
    try {
      await exportGradesCSV(course.id);
      toast('Notas exportadas en CSV', { type: 'success' });
    } catch (err) {
      console.error('[notas] Error al exportar', err);
      toast('No se ha podido exportar el archivo', { type: 'error' });
    } finally {
      setExporting(false);
    }
  };

  const hasGrades = rows.some((r) => r.summary.provisional !== null);
  const sortedCourses = [...courses].sort((a, b) => b.startDate.localeCompare(a.startDate));

  return (
    <Page
      title="Notas"
      subtitle={course.name}
      actions={
        <Button
          size="sm"
          icon={<Download className="size-4" />}
          onClick={() => void doExport()}
          disabled={exporting || rows.length === 0}
          title="Exportar las notas del curso a un archivo CSV (Excel, Numbers…)"
        >
          <span className="hidden sm:inline">Exportar CSV</span>
          <span className="sm:hidden">CSV</span>
        </Button>
      }
      toolbar={
        courses.length > 1 ? (
          <div className="flex items-center gap-2">
            <label htmlFor="grades-course" className="shrink-0 text-[13px] font-medium text-muted">
              Curso
            </label>
            <Select id="grades-course" className="max-w-xs flex-1" value={course.id} onChange={(e) => setActiveCourse(e.target.value)}>
              {sortedCourses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </div>
        ) : undefined
      }
    >
      {rows.length === 0 ? (
        <Card>
          <EmptyState
            icon={<GraduationCap />}
            title="Todavía no hay asignaturas"
            description="Crea tus asignaturas y podrás apuntar las notas de cada evaluación, con su media ponderada."
            action={
              <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => openEditor({ kind: 'subject' })}>
                Nueva asignatura
              </Button>
            }
          />
        </Card>
      ) : (
        <div className="stagger space-y-5">
          <OverallCard course={course} rows={rows} average={overall?.average ?? null} count={overall?.count ?? 0} byCredits={overall?.weightedByCredits ?? false} />

          <section>
            <SectionTitle>Asignaturas · {course.name}</SectionTitle>
            {/* Tabla en pantallas anchas */}
            <Card padded={false} className="hidden overflow-hidden md:block">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-line text-left text-[11px] font-semibold uppercase tracking-wide text-faint">
                      <th className="px-4 py-2.5 font-semibold">Asignatura</th>
                      {course.periods.map((p) => (
                        <th key={p.id} className="px-2 py-2.5 text-center font-semibold" title={p.name}>
                          {shortPeriodName(p.name)}
                        </th>
                      ))}
                      <th className="px-3 py-2.5 text-center font-semibold">Nota final</th>
                      <th className="px-3 py-2.5 font-semibold">Objetivo</th>
                      <th className="w-8" />
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => (
                      <SubjectRow key={row.subject.id} row={row} course={course} onOpen={(q) => navigate(`/notas/${row.subject.id}${q}`)} />
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>

            {/* Tarjetas en móvil */}
            <div className="space-y-3 md:hidden">
              {rows.map((row) => (
                <SubjectCard key={row.subject.id} row={row} course={course} />
              ))}
            </div>

            <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
              <span className="inline-flex items-center gap-1.5">
                <StateDot complete /> Definitiva: todo calificado
              </span>
              <span className="inline-flex items-center gap-1.5">
                <StateDot complete={false} /> Provisional: con lo calificado hasta ahora (lo pendiente no cuenta como cero)
              </span>
            </p>
          </section>

          {!hasGrades && (
            <p className="text-center text-sm text-muted">Abre una asignatura para añadir su primera nota.</p>
          )}
        </div>
      )}
    </Page>
  );
}

/* ───────────── Media global ───────────── */

function OverallCard({
  course,
  rows,
  average,
  count,
  byCredits,
}: {
  course: Course;
  rows: Row[];
  average: number | null;
  count: number;
  byCredits: boolean;
}) {
  const graded = rows.filter((r) => r.summary.provisional !== null);
  const passed = graded.filter((r) => isPass(r.summary.provisional, course)).length;
  const failed = graded.length - passed;
  const allDefinitive = graded.length > 0 && graded.length === rows.length && graded.every((r) => r.summary.complete);
  const pass = average === null ? null : average >= course.passMark - 1e-9;
  const color = pass === null ? 'var(--faint)' : pass ? 'var(--ok)' : 'var(--danger)';

  return (
    <Card className="flex flex-col gap-4 sm:flex-row sm:items-center">
      <div className="flex items-center gap-4">
        <ProgressRing
          value={average === null ? 0 : average / course.scaleMax}
          size={92}
          stroke={8}
          color={color}
          label={average === null ? 'Sin media todavía' : `Media ${fmtNum(average, 2)} sobre ${fmtNum(course.scaleMax, 2, true)}`}
        >
          <span className="tabular text-xl font-bold leading-none text-ink">{average === null ? '—' : fmtNum(average, 2)}</span>
          <span className="mt-0.5 text-[10px] text-faint">sobre {fmtNum(course.scaleMax, 2, true)}</span>
        </ProgressRing>
        <div className="min-w-0">
          <p className="text-[15px] font-semibold text-ink">Media del curso</p>
          <p className="mt-0.5 text-[13px] text-muted">
            {average === null
              ? 'Aparecerá cuando alguna asignatura tenga notas.'
              : `Media de ${pluralize(count, 'asignatura con nota', 'asignaturas con nota')}${byCredits ? ', ponderada por créditos' : ''}.`}
          </p>
          {average !== null && !byCredits && (
            <p className="mt-0.5 text-xs text-faint">Todas las asignaturas valen lo mismo. Si indicas los créditos de todas, se ponderará por créditos.</p>
          )}
        </div>
      </div>
      <div className="flex flex-wrap gap-1.5 sm:ml-auto sm:max-w-[16rem] sm:justify-end">
        {average !== null && (
          <Badge tone={allDefinitive ? 'ok' : 'warn'} title={allDefinitive ? 'Todas las asignaturas tienen todo calificado' : 'Aún quedan notas por poner'}>
            {allDefinitive ? 'Definitiva' : 'Provisional'}
          </Badge>
        )}
        {passed > 0 && <Badge tone="ok">{pluralize(passed, 'aprobada', 'aprobadas')}</Badge>}
        {failed > 0 && <Badge tone="danger">{pluralize(failed, 'suspensa', 'suspensas')}</Badge>}
        {rows.length - graded.length > 0 && <Badge>{pluralize(rows.length - graded.length, 'sin notas', 'sin notas')}</Badge>}
        <Badge title="Nota mínima para aprobar">Aprobado: {fmtNum(course.passMark, 2, true)}</Badge>
      </div>
    </Card>
  );
}

/* ───────────── Fila / tarjeta de asignatura ───────────── */

function StateDot({ complete }: { complete: boolean }) {
  return (
    <span
      aria-hidden
      className={cx('inline-block size-2 shrink-0 rounded-full border', complete ? 'border-ok bg-ok' : 'border-warn bg-transparent')}
    />
  );
}

function PeriodCell({ grade, complete, course }: { grade: number | null; complete: boolean; course: Course }) {
  if (grade === null) return <span className="text-faint">—</span>;
  return (
    <span
      className="inline-flex items-center gap-1.5"
      title={complete ? 'Nota definitiva' : 'Nota provisional: quedan notas por poner'}
    >
      <GradeNumber value={grade} course={course} />
      <StateDot complete={complete} />
      <span className="sr-only">{complete ? 'definitiva' : 'provisional'}</span>
    </span>
  );
}

function TargetInfo({ row, course, compact }: { row: Row; course: Course; compact?: boolean }) {
  const target = row.subject.targetGrade;
  if (target === null) return compact ? null : <span className="text-faint">—</span>;
  const shown = shownGrade(row.summary.provisional, course);
  const met = shown !== null && shown >= target - 1e-9;
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <span className="inline-flex items-center gap-1 text-[13px] text-muted">
        <Target className="size-3.5" aria-hidden />
        {fmtNum(target, 2, true)}
      </span>
      {shown !== null &&
        (met ? (
          <Badge tone="ok">Cumplido</Badge>
        ) : (
          <Badge tone="warn" title="Diferencia entre tu nota actual y tu objetivo">
            Faltan {fmtNum(target - shown, 2, true)}
          </Badge>
        ))}
    </span>
  );
}

function WarningBadge({ count }: { count: number }) {
  if (count === 0) return null;
  return (
    <Badge tone="warn" title="Hay avisos en los criterios de evaluación">
      <TriangleAlert className="size-3" aria-hidden />
      {pluralize(count, 'aviso', 'avisos')}
    </Badge>
  );
}

function SubjectRow({ row, course, onOpen }: { row: Row; course: Course; onOpen: (query: string) => void }) {
  const { subject, summary, warnings } = row;
  const byPeriod = new Map(summary.periods.map((p) => [p.periodId, p]));
  return (
    <tr
      className="cursor-pointer border-b border-line transition last:border-b-0 hover:bg-surface-2"
      onClick={() => onOpen('')}
    >
      <td className="px-4 py-3">
        <div className="flex items-center gap-3">
          <SubjectAvatar color={subject.color} icon={subject.icon} size={36} />
          <div className="min-w-0">
            <Link
              to={`/notas/${subject.id}`}
              onClick={(e) => e.stopPropagation()}
              className="block max-w-[16rem] truncate font-medium text-ink hover:underline"
            >
              {subject.name || 'Sin nombre'}
            </Link>
            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted">
              {subject.teacher && <span className="max-w-[12rem] truncate">{subject.teacher}</span>}
              {subject.credits !== null && <span>{fmtNum(subject.credits, 1, true)} créd.</span>}
              <span
                onClick={(e) => {
                  e.stopPropagation();
                  onOpen('?tab=criterios');
                }}
              >
                <WarningBadge count={warnings.length} />
              </span>
            </div>
          </div>
        </div>
      </td>
      {course.periods.map((p) => {
        const s = byPeriod.get(p.id);
        return (
          <td key={p.id} className="px-2 py-3 text-center">
            <PeriodCell grade={s?.provisional ?? null} complete={s?.complete ?? false} course={course} />
          </td>
        );
      })}
      <td className="px-3 py-3 text-center">
        {summary.provisional === null ? (
          <span className="text-faint">—</span>
        ) : (
          <span className="inline-flex flex-col items-center leading-tight">
            <GradeNumber value={summary.provisional} course={course} className="text-base" />
            <span className="text-[10px] font-medium uppercase tracking-wide text-faint">{summary.complete ? 'Definitiva' : 'Provisional'}</span>
          </span>
        )}
      </td>
      <td className="px-3 py-3">
        <TargetInfo row={row} course={course} />
      </td>
      <td className="pr-3 text-faint">
        <ChevronRight className="size-4" aria-hidden />
      </td>
    </tr>
  );
}

function SubjectCard({ row, course }: { row: Row; course: Course }) {
  const { subject, summary, warnings } = row;
  const byPeriod = new Map(summary.periods.map((p) => [p.periodId, p]));
  return (
    <Link to={`/notas/${subject.id}`} className="block">
      <Card className="transition active:bg-surface-2">
        <div className="flex items-center gap-3">
          <SubjectAvatar color={subject.color} icon={subject.icon} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[15px] font-semibold text-ink">{subject.name || 'Sin nombre'}</p>
            <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
              <TargetInfo row={row} course={course} compact />
              <WarningBadge count={warnings.length} />
            </div>
          </div>
          <div className="shrink-0 text-right leading-tight">
            <p className="tabular text-2xl font-bold" style={{ color: gradeColorVar(summary.provisional, course) }}>
              {fmtGrade(summary.provisional, course)}
            </p>
            <p className="text-[10px] font-medium uppercase tracking-wide text-faint">
              {summary.provisional === null ? 'Sin notas' : summary.complete ? 'Definitiva' : 'Provisional'}
            </p>
          </div>
        </div>
        <div
          className="mt-3 grid gap-1.5"
          style={{ gridTemplateColumns: `repeat(${Math.min(4, Math.max(1, course.periods.length))}, minmax(0, 1fr))` }}
        >
          {course.periods.map((p) => {
            const s = byPeriod.get(p.id);
            return (
              <div key={p.id} className="min-w-0 rounded-lg bg-surface-2 px-2 py-1.5 text-center">
                <p className="truncate text-[10px] font-medium uppercase tracking-wide text-faint">{shortPeriodName(p.name)}</p>
                <div className="mt-0.5 text-sm">
                  <PeriodCell grade={s?.provisional ?? null} complete={s?.complete ?? false} course={course} />
                </div>
              </div>
            );
          })}
        </div>
      </Card>
    </Link>
  );
}
