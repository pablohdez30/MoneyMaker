/** Utilidades compartidas por las pantallas de asignaturas. */
import { diffDays, todayISO } from '@/lib/dates';
import { fmtNum } from '@/lib/format';
import { roundGrade } from '@/lib/grades';
import { DIFFICULTY_LABELS } from '@/lib/labels';
import { SUBJECT_COLORS } from '@/state/defaults';
import { commit, getData, type Op } from '@/state/store';
import { cx } from '@/components/ui';
import type { Course, ID, ISODate } from '@/types';

/** Nota con el redondeo y los decimales configurados en el curso. */
export function gradeText(n: number | null | undefined, course: Course | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  if (!course) return fmtNum(n, 2);
  const rounded = roundGrade(n, course) ?? n;
  return fmtNum(rounded, course.rounding.mode === 'none' ? 2 : course.rounding.decimals);
}

/** Color de una nota: suspenso, objetivo alcanzado o neutro. */
export function gradeClass(n: number | null | undefined, course: Course | null | undefined, target?: number | null): string {
  if (n === null || n === undefined) return 'text-faint';
  if (!course) return 'text-ink';
  if (n < course.passMark) return 'text-danger';
  if (target !== null && target !== undefined && n >= target) return 'text-ok';
  return 'text-ink';
}

/** «Examen hoy», «Examen mañana», «Examen en 9 días». */
export function examCountdown(date: ISODate, today: ISODate = todayISO()): string {
  const n = diffDays(date, today);
  if (n === 0) return 'Examen hoy';
  if (n === 1) return 'Examen mañana';
  return `Examen en ${n} días`;
}

/** Urgencia de una fecha: para colorear los días que faltan. */
export function urgencyTone(date: ISODate, today: ISODate = todayISO()): 'danger' | 'warn' | 'neutral' {
  const n = diffDays(date, today);
  if (n <= 2) return 'danger';
  if (n <= 7) return 'warn';
  return 'neutral';
}

/** Primer color de la paleta que aún no usa ninguna asignatura del curso. */
export function unusedColor(courseId: ID | null | undefined): string {
  const used = new Map<string, number>();
  for (const s of getData().subjects) {
    if (s.courseId !== courseId || s.archived) continue;
    used.set(s.color.toLowerCase(), (used.get(s.color.toLowerCase()) ?? 0) + 1);
  }
  let best = SUBJECT_COLORS[0];
  let bestCount = Infinity;
  for (const c of SUBJECT_COLORS) {
    const n = used.get(c.toLowerCase()) ?? 0;
    if (n < bestCount) {
      best = c;
      bestCount = n;
    }
  }
  return best;
}

/** Guarda la ordenación manual de las asignaturas (solo escribe las que cambian). */
export function reorderSubjects(orderedIds: ID[]): void {
  const byId = new Map(getData().subjects.map((s) => [s.id, s]));
  const ops: Op[] = [];
  orderedIds.forEach((id, index) => {
    const s = byId.get(id);
    if (s && s.order !== index) ops.push({ c: 'subjects', put: { ...s, order: index } });
  });
  commit(ops);
}

/** Cinco puntos que indican la dificultad (1–5). */
export function DifficultyDots({ value, color, className }: { value: number; color?: string; className?: string }) {
  const v = Math.max(1, Math.min(5, Math.round(value)));
  return (
    <span
      className={cx('inline-flex items-center gap-[3px]', className)}
      role="img"
      aria-label={`Dificultad: ${DIFFICULTY_LABELS[v - 1]}`}
      title={`Dificultad: ${DIFFICULTY_LABELS[v - 1]}`}
    >
      {[1, 2, 3, 4, 5].map((i) => (
        <span
          key={i}
          className="size-1.5 rounded-full"
          style={{ backgroundColor: i <= v ? (color ?? 'var(--muted)') : 'var(--surface-3)' }}
        />
      ))}
    </span>
  );
}
