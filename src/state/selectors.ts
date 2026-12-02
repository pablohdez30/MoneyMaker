/** Selectores de uso frecuente sobre el estado global. */
import { useMemo } from 'react';
import { gradeContext, overallAverage, summarizeCourse, type CourseSummary, type OverallAverage } from '@/lib/grades';
import { todayISO } from '@/lib/dates';
import type { Course, ID, Subject, Task } from '@/types';
import { useData } from './store';

export function useActiveCourse(): Course | null {
  const courses = useData((s) => s.courses);
  const activeId = useData((s) => s.settings.activeCourseId);
  return useMemo(() => courses.find((c) => c.id === activeId) ?? courses[0] ?? null, [courses, activeId]);
}

export function sortSubjects(subjects: Subject[]): Subject[] {
  return [...subjects].sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, 'es'));
}

/** Asignaturas del curso activo, ordenadas. */
export function useCourseSubjects(includeArchived = false): Subject[] {
  const subjects = useData((s) => s.subjects);
  const course = useActiveCourse();
  return useMemo(
    () => sortSubjects(subjects.filter((s) => s.courseId === course?.id && (includeArchived || !s.archived))),
    [subjects, course?.id, includeArchived],
  );
}

export function useSubjectMap(): Map<ID, Subject> {
  const subjects = useData((s) => s.subjects);
  return useMemo(() => new Map(subjects.map((s) => [s.id, s])), [subjects]);
}

export function useSubject(id: ID | null | undefined): Subject | undefined {
  return useData((s) => (id ? s.subjects.find((x) => x.id === id) : undefined));
}

/** Resumen de notas de una asignatura en su curso. */
export function useSubjectGrades(subject: Subject | undefined): CourseSummary | null {
  const courses = useData((s) => s.courses);
  const grades = useData((s) => s.grades);
  return useMemo(() => {
    if (!subject) return null;
    const course = courses.find((c) => c.id === subject.courseId);
    if (!course) return null;
    return summarizeCourse(gradeContext(course, subject, grades));
  }, [subject, courses, grades]);
}

/** Media de todas las asignaturas del curso activo. */
export function useOverallAverage(): OverallAverage | null {
  const course = useActiveCourse();
  const subjects = useData((s) => s.subjects);
  const grades = useData((s) => s.grades);
  return useMemo(() => (course ? overallAverage(course, subjects, grades) : null), [course, subjects, grades]);
}

export function isOverdue(task: Task, today = todayISO()): boolean {
  return task.status !== 'done' && !!task.dueDate && task.dueDate < today;
}
