/**
 * Utilidades de presentación compartidas por las pantallas de notas.
 * Aquí NO hay cálculos de medias: todo sale del motor (`@/lib/grades`).
 */
import type { ReactNode } from 'react';
import { Badge, cx } from '@/components/ui';
import { todayISO } from '@/lib/dates';
import { fmtNum } from '@/lib/format';
import { roundGrade } from '@/lib/grades';
import type { Course, GradeItem, ID, Period, Subject } from '@/types';

/** Valor que se enseña en pantalla: la nota con el redondeo configurado en el curso. */
export function shownGrade(n: number | null | undefined, course: Course): number | null {
  if (n === null || n === undefined || !Number.isFinite(n)) return null;
  const rounded = roundGrade(n, course) as number;
  const f = Math.pow(10, course.rounding.decimals);
  let shown = Math.round(rounded * f + 1e-9) / f;
  // Con «sin redondeo» solo se recortan decimales para mostrar la nota. Nunca
  // se enseña un aprobado que no se tiene (4,996 se ve como 4,99 y no como 5,00).
  if (rounded < course.passMark - 1e-9 && shown >= course.passMark - 1e-9) {
    shown = Math.floor(rounded * f + 1e-9) / f;
  }
  return shown;
}

/** Nota formateada con coma decimal y los decimales del curso. */
export function fmtGrade(n: number | null | undefined, course: Course): string {
  const shown = shownGrade(n, course);
  return shown === null ? '—' : fmtNum(shown, course.rounding.decimals);
}

/** Nota tal cual la escribió el usuario (sin ceros de relleno): «7», «6,5». */
export function fmtRaw(n: number | null | undefined): string {
  return n === null || n === undefined ? '—' : fmtNum(n, 2, true);
}

/** ¿La nota (ya redondeada como manda el curso) llega al aprobado? */
export function isPass(n: number | null | undefined, course: Course): boolean | null {
  if (n === null || n === undefined) return null;
  return (roundGrade(n, course) as number) >= course.passMark - 1e-9;
}

export function gradeToneClass(n: number | null | undefined, course: Course): string {
  const pass = isPass(n, course);
  return pass === null ? 'text-faint' : pass ? 'text-ok' : 'text-danger';
}

export function gradeColorVar(n: number | null | undefined, course: Course): string {
  const pass = isPass(n, course);
  return pass === null ? 'var(--faint)' : pass ? 'var(--ok)' : 'var(--danger)';
}

/** Número de nota coloreado según aprobado / suspenso. */
export function GradeNumber({
  value,
  course,
  className,
  title,
}: {
  value: number | null | undefined;
  course: Course;
  className?: string;
  title?: string;
}) {
  return (
    <span title={title} className={cx('tabular font-semibold', gradeToneClass(value, course), className)}>
      {fmtGrade(value, course)}
    </span>
  );
}

/** Etiqueta «Definitiva» / «Provisional» / «Sin notas». */
export function StateBadge({ grade, complete, className }: { grade: number | null; complete: boolean; className?: string }) {
  if (grade === null) return <Badge className={className}>Sin notas</Badge>;
  return complete ? (
    <Badge tone="ok" className={className} title="Todo está calificado">
      Definitiva
    </Badge>
  ) : (
    <Badge tone="warn" className={className} title="Con lo calificado hasta ahora; lo pendiente no cuenta">
      Provisional
    </Badge>
  );
}

/** «1.ª evaluación» → «1.ª ev.», «Evaluación final» → «Final». */
export function shortPeriodName(name: string): string {
  const n = name.trim();
  if (/^evaluaci[oó]n\s+final$/i.test(n)) return 'Final';
  if (/^evaluaci[oó]n\s+(ordinaria|extraordinaria)$/i.test(n)) return n.replace(/^evaluaci[oó]n\s+/i, '').replace(/^./, (c) => c.toUpperCase());
  return n
    .replace(/evaluaci[oó]n/gi, 'ev.')
    .replace(/cuatrimestre/gi, 'cuatr.')
    .replace(/trimestre/gi, 'trim.')
    .replace(/semestre/gi, 'sem.');
}

/** Evaluación que se abre por defecto: la que está en curso o la última con notas. */
export function defaultPeriodId(course: Course, subject: Subject, items: GradeItem[]): ID | null {
  const periods = course.periods.filter((p) => subject.grading.periods[p.id]);
  if (periods.length === 0) return null;
  const today = todayISO();
  const current = periods.find((p) => p.startDate && p.endDate && p.startDate <= today && today <= p.endDate);
  if (current) return current.id;
  const withItems = periods.filter((p) => items.some((g) => g.periodId === p.id));
  if (withItems.length > 0) return withItems[withItems.length - 1].id;
  return periods[0].id;
}

/** ¿La evaluación final sustituye a la media (en vez de ponderar como una más)? */
export function isReplacingFinal(period: Period, subject: Subject): boolean {
  return period.kind === 'final' && subject.grading.finalPeriodRule !== 'weighted';
}

/** Par etiqueta / valor para las cabeceras de resumen. */
export function Stat({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <div className="min-w-0 rounded-xl bg-surface-2 px-3 py-2" title={hint}>
      <p className="truncate text-[11px] font-medium uppercase tracking-wide text-faint">{label}</p>
      <div className="mt-0.5 text-[15px] font-semibold text-ink">{children}</div>
    </div>
  );
}

/** Porcentaje sin decimales de más: «30 %», «33,33 %». */
export function pct(n: number): string {
  return `${fmtNum(n, 2, true)} %`;
}
