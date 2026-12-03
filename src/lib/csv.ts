/**
 * Exportación de notas a CSV. Se usa «;» como separador y coma decimal, que es
 * lo que esperan Excel, Numbers y LibreOffice configurados en español.
 */
import { fmtNumeric } from './dates';
import { fmtNum } from './format';
import { gradeContext, roundGrade, summarizeCourse } from './grades';
import type { AppData, Course, ID } from '@/types';

function cell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  const s = String(value);
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const num = (n: number | null | undefined, decimals = 2) =>
  n === null || n === undefined ? '' : fmtNum(n, decimals, true);

/**
 * Media con el redondeo del curso. Al recortar a dos decimales nunca se
 * escribe un aprobado que no se tiene (4,996 → 4,99 y no 5).
 */
function average(n: number | null, course: Course): string {
  const rounded = roundGrade(n, course);
  if (rounded === null) return '';
  let shown = Math.round(rounded * 100 + 1e-9) / 100;
  if (rounded < course.passMark - 1e-9 && shown >= course.passMark - 1e-9) shown = Math.floor(rounded * 100 + 1e-9) / 100;
  return num(shown, 2);
}

/** Notas de un curso (o de todos): una fila por nota y un resumen por asignatura. */
export function buildGradesCSV(data: AppData, courseId?: ID | null): string {
  const rows: string[][] = [
    [
      'Curso',
      'Asignatura',
      'Evaluación',
      'Categoría',
      'Nombre',
      'Fecha',
      'Nota',
      'Nota máxima',
      'Nota en la escala del curso',
      'Peso en la evaluación (%)',
      'Estado',
      'Observaciones',
    ],
  ];
  const courses = data.courses.filter((c) => !courseId || c.id === courseId);
  const summary: string[][] = [];

  for (const course of courses) {
    const subjects = data.subjects
      .filter((s) => s.courseId === course.id)
      .sort((a, b) => a.name.localeCompare(b.name, 'es'));
    for (const subject of subjects) {
      const ctx = gradeContext(course, subject, data.grades);
      const result = summarizeCourse(ctx);
      for (const period of result.periods) {
        const periodName = course.periods.find((p) => p.id === period.periodId)?.name ?? '';
        for (const cat of period.detail.categories) {
          for (const it of cat.items) {
            rows.push([
              course.name,
              subject.name,
              periodName,
              cat.category.name,
              it.item.name,
              it.item.date ? fmtNumeric(it.item.date) : '',
              num(it.item.score),
              num(it.item.maxScore),
              num(it.scaled),
              num(it.effectivePct),
              it.pending ? 'Pendiente' : it.recovered ? 'Recuperada' : 'Calificada',
              it.item.notes,
            ]);
          }
        }
        for (const rec of [
          ...period.detail.recoveries,
          ...ctx.items
            .filter((g) => g.periodId === period.periodId && g.recovery?.target === 'item')
            .map((item) => ({ item, scaled: item.score === null ? null : (item.score / (item.maxScore || 1)) * course.scaleMax, pending: item.score === null })),
        ]) {
          rows.push([
            course.name,
            subject.name,
            periodName,
            'Recuperación',
            rec.item.name,
            rec.item.date ? fmtNumeric(rec.item.date) : '',
            num(rec.item.score),
            num(rec.item.maxScore),
            num(rec.scaled),
            '',
            rec.pending ? 'Pendiente' : 'Calificada',
            rec.item.notes,
          ]);
        }
        summary.push([
          course.name,
          subject.name,
          periodName,
          average(period.provisional, course),
          period.complete ? 'Definitiva' : 'Provisional',
          num(period.config.weight),
        ]);
      }
      summary.push([
        course.name,
        subject.name,
        'NOTA FINAL DEL CURSO',
        average(result.provisional, course),
        result.complete ? 'Definitiva' : 'Provisional',
        '',
      ]);
    }
  }

  const lines = rows.map((r) => r.map(cell).join(';'));
  lines.push('', ['Resumen'].map(cell).join(';'));
  lines.push(['Curso', 'Asignatura', 'Evaluación', 'Nota', 'Estado', 'Peso en el curso (%)'].map(cell).join(';'));
  for (const r of summary) lines.push(r.map(cell).join(';'));
  return lines.join('\r\n') + '\r\n';
}
