import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  DndContext,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import { SortableContext, arrayMove, rectSortingStrategy, sortableKeyboardCoordinates, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  Archive,
  ArchiveRestore,
  CalendarClock,
  ChevronDown,
  GraduationCap,
  GripVertical,
  ListChecks,
  Plus,
  Target,
} from 'lucide-react';
import {
  Badge,
  Button,
  EmptyState,
  Page,
  ProgressRing,
  Select,
  SubjectAvatar,
  cx,
} from '@/components/ui';
import { todayISO } from '@/lib/dates';
import { fmtNum, pluralize } from '@/lib/format';
import { gradeContext, summarizeCourse, type CourseSummary } from '@/lib/grades';
import { syllabusProgress } from '@/lib/labels';
import { saveSubject, setActiveCourse } from '@/state/actions';
import { isOverdue, useActiveCourse, useCourseSubjects } from '@/state/selectors';
import { useData } from '@/state/store';
import { openEditor, toast } from '@/state/ui';
import type { Course, Exam, ID, Subject } from '@/types';
import { DifficultyDots, examCountdown, gradeClass, gradeText, reorderSubjects, urgencyTone } from './shared';

type SortMode = 'manual' | 'name' | 'average' | 'progress';
const SORT_KEY = 'aula.subjects.sort';
const SORT_OPTIONS: { id: SortMode; label: string }[] = [
  { id: 'manual', label: 'Mi orden' },
  { id: 'name', label: 'Nombre' },
  { id: 'average', label: 'Media' },
  { id: 'progress', label: 'Progreso del temario' },
];

function readSort(): SortMode {
  try {
    const v = localStorage.getItem(SORT_KEY);
    if (SORT_OPTIONS.some((o) => o.id === v)) return v as SortMode;
  } catch {
    /* sin almacenamiento local */
  }
  return 'manual';
}

interface SubjectInfo {
  subject: Subject;
  summary: CourseSummary | null;
  progress: number;
  nextExam: Exam | null;
  pendingTasks: number;
  overdueTasks: number;
}

export default function SubjectsPage() {
  const course = useActiveCourse();
  const courses = useData((s) => s.courses);
  const all = useCourseSubjects(true);
  const grades = useData((s) => s.grades);
  const exams = useData((s) => s.exams);
  const tasks = useData((s) => s.tasks);
  const [sort, setSortState] = useState<SortMode>(readSort);
  const [showArchived, setShowArchived] = useState(false);
  const today = todayISO();

  const setSort = (mode: SortMode) => {
    setSortState(mode);
    try {
      localStorage.setItem(SORT_KEY, mode);
    } catch {
      /* sin almacenamiento local */
    }
  };

  const active = useMemo(() => all.filter((s) => !s.archived), [all]);
  const archived = useMemo(() => all.filter((s) => s.archived), [all]);

  const infos = useMemo<SubjectInfo[]>(() => {
    const list = active.map((subject) => {
      const upcoming = exams
        .filter((e) => e.subjectId === subject.id && e.date >= today)
        .sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '').localeCompare(b.time ?? ''));
      const pending = tasks.filter((t) => t.subjectId === subject.id && t.status !== 'done');
      return {
        subject,
        summary: course ? summarizeCourse(gradeContext(course, subject, grades)) : null,
        progress: syllabusProgress(subject),
        nextExam: upcoming[0] ?? null,
        pendingTasks: pending.length,
        overdueTasks: pending.filter((t) => isOverdue(t, today)).length,
      };
    });
    if (sort === 'name') list.sort((a, b) => a.subject.name.localeCompare(b.subject.name, 'es'));
    else if (sort === 'average') {
      // De mayor a menor; las que aún no tienen notas, al final.
      list.sort((a, b) => (b.summary?.provisional ?? -1) - (a.summary?.provisional ?? -1));
    } else if (sort === 'progress') list.sort((a, b) => b.progress - a.progress);
    return list;
  }, [active, course, grades, exams, tasks, sort, today]);

  const sensors = useSensors(
    // Ratón y dedo por separado: el tirador tiene `touch-none`, así que basta con mover unos píxeles.
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const onDragEnd = (event: DragEndEvent) => {
    const { active: dragged, over } = event;
    if (!over || dragged.id === over.id) return;
    const ids = infos.map((i) => i.subject.id);
    const from = ids.indexOf(String(dragged.id));
    const to = ids.indexOf(String(over.id));
    if (from < 0 || to < 0) return;
    reorderSubjects(arrayMove(ids, from, to));
  };

  const sortedCourses = useMemo(() => [...courses].sort((a, b) => b.startDate.localeCompare(a.startDate)), [courses]);
  const subtitle = course ? (
    <>
      {active.length === 0 ? 'Sin asignaturas' : pluralize(active.length, 'asignatura', 'asignaturas')}
      <span className="hidden sm:inline"> · {course.name}</span>
    </>
  ) : undefined;

  return (
    <Page
      title="Asignaturas"
      subtitle={subtitle}
      actions={
        <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => openEditor({ kind: 'subject' })}>
          <span className="hidden sm:inline">Nueva asignatura</span>
          <span className="sm:hidden">Nueva</span>
        </Button>
      }
      toolbar={
        (sortedCourses.length > 1 || active.length > 1) && (
          <div className="flex flex-wrap items-center gap-2">
            {sortedCourses.length > 1 && (
              <Select
                aria-label="Curso"
                className="w-full sm:w-56"
                value={course?.id ?? ''}
                onChange={(e) => setActiveCourse(e.target.value)}
              >
                {sortedCourses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            )}
            {active.length > 1 && (
              <label className="flex w-full items-center gap-2 text-[13px] text-muted sm:ml-auto sm:w-auto">
                <span className="shrink-0">Ordenar por</span>
                <Select
                  aria-label="Ordenar asignaturas"
                  className="flex-1 sm:w-52 sm:flex-none"
                  value={sort}
                  onChange={(e) => setSort(e.target.value as SortMode)}
                >
                  {SORT_OPTIONS.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.label}
                    </option>
                  ))}
                </Select>
              </label>
            )}
          </div>
        )
      }
    >
      {active.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-line-strong bg-surface">
          <EmptyState
            icon={<GraduationCap />}
            title={archived.length > 0 ? 'No tienes asignaturas activas' : 'Aún no tienes asignaturas'}
            description="Crea tus asignaturas para organizar el temario, el horario, los exámenes y las notas. El planificador usa su temario y su dificultad para repartir el estudio."
            action={
              <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => openEditor({ kind: 'subject' })}>
                Crear asignatura
              </Button>
            }
          />
        </div>
      ) : (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext items={infos.map((i) => i.subject.id)} strategy={rectSortingStrategy}>
            <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {infos.map((info) => (
                <SubjectCard key={info.subject.id} info={info} course={course} sortable={sort === 'manual' && infos.length > 1} />
              ))}
            </ul>
          </SortableContext>
        </DndContext>
      )}

      {sort === 'manual' && active.length > 1 && (
        <p className="mt-3 flex items-center gap-1.5 text-xs text-faint">
          <GripVertical className="size-3.5" aria-hidden />
          Arrastra una tarjeta por el tirador para cambiar el orden.
        </p>
      )}

      {archived.length > 0 && (
        <section className="mt-8">
          <button
            type="button"
            aria-expanded={showArchived}
            onClick={() => setShowArchived((v) => !v)}
            className="flex min-h-10 items-center gap-2 rounded-lg pr-2 text-xs font-semibold uppercase tracking-wide text-faint transition hover:text-ink"
          >
            <ChevronDown className={cx('size-4 transition-transform', !showArchived && '-rotate-90')} aria-hidden />
            <Archive className="size-3.5" aria-hidden />
            Archivadas ({archived.length})
          </button>
          {showArchived && (
            <ul className="mt-2 divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
              {archived.map((s) => (
                <ArchivedRow key={s.id} subject={s} />
              ))}
            </ul>
          )}
        </section>
      )}
    </Page>
  );
}

/* ───────────── Tarjeta ───────────── */

function SubjectCard({ info, course, sortable }: { info: SubjectInfo; course: Course | null; sortable: boolean }) {
  const { subject, summary, progress, nextExam, pendingTasks, overdueTasks } = info;
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: subject.id,
    disabled: !sortable,
  });
  const average = summary?.provisional ?? null;
  const topics = subject.topics.length;
  const doneTopics = subject.topics.filter((t) => t.status === 'studied' || t.status === 'mastered').length;

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cx(
        // Solo se anima la opacidad: una animación de `transform` anularía el arrastre.
        'group relative animate-fade-in overflow-hidden rounded-2xl border border-line bg-surface shadow-card transition-shadow',
        isDragging ? 'z-10 shadow-pop' : 'hover:shadow-pop',
      )}
    >
      <span className="absolute inset-y-0 left-0 w-1" style={{ backgroundColor: subject.color }} aria-hidden />
      <Link to={`/asignaturas/${subject.id}`} className="block p-4 pl-5 outline-offset-[-2px]" draggable={false}>
        <div className={cx('flex items-start gap-3', sortable && 'pr-9')}>
          <SubjectAvatar color={subject.color} icon={subject.icon} size={44} />
          <div className="min-w-0 flex-1">
            <h2 className="line-clamp-2 text-[15px] font-semibold leading-snug text-ink">{subject.name || 'Sin nombre'}</h2>
            <p className="truncate text-xs text-muted">{subject.teacher || 'Sin profesor/a'}</p>
            <DifficultyDots value={subject.difficulty} color={subject.color} className="mt-1.5" />
          </div>
        </div>

        <div className="mt-4 flex items-center gap-4">
          <ProgressRing value={progress} size={60} stroke={6} color={subject.color} label={`Temario: ${Math.round(progress * 100)} %`}>
            <span className="tabular text-[13px] font-semibold text-ink">{Math.round(progress * 100)}%</span>
          </ProgressRing>
          <dl className="grid min-w-0 flex-1 grid-cols-2 gap-x-3">
            <div className="min-w-0">
              <dt className="text-[11px] font-medium uppercase tracking-wide text-faint">Media</dt>
              <dd className={cx('tabular text-xl font-bold leading-tight', gradeClass(average, course, subject.targetGrade))}>
                {gradeText(average, course)}
              </dd>
              <dd className="flex items-center gap-1 truncate text-[11px] text-muted">
                {subject.targetGrade !== null ? (
                  <>
                    <Target className="size-3 shrink-0" aria-hidden />
                    Objetivo {fmtNum(subject.targetGrade, 2, true)}
                  </>
                ) : average === null ? (
                  'Sin notas'
                ) : summary?.complete ? (
                  'Definitiva'
                ) : (
                  'Provisional'
                )}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-[11px] font-medium uppercase tracking-wide text-faint">Temario</dt>
              <dd className="tabular text-xl font-bold leading-tight text-ink">
                {topics === 0 ? '—' : `${doneTopics}/${topics}`}
              </dd>
              <dd className="truncate text-[11px] text-muted">{topics === 0 ? 'Sin temas' : 'temas estudiados'}</dd>
            </div>
          </dl>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-1.5">
          {nextExam ? (
            <Badge tone={urgencyTone(nextExam.date) === 'neutral' ? 'accent' : urgencyTone(nextExam.date) === 'warn' ? 'warn' : 'danger'} title={nextExam.title}>
              <CalendarClock className="size-3" aria-hidden />
              {examCountdown(nextExam.date)}
            </Badge>
          ) : (
            <Badge>Sin exámenes a la vista</Badge>
          )}
          {pendingTasks > 0 && (
            <Badge tone={overdueTasks > 0 ? 'danger' : 'neutral'}>
              <ListChecks className="size-3" aria-hidden />
              {pluralize(pendingTasks, 'tarea', 'tareas')}
              {overdueTasks > 0 && ` · ${overdueTasks} con retraso`}
            </Badge>
          )}
        </div>
      </Link>
      {sortable && (
        <button
          type="button"
          ref={setActivatorNodeRef}
          aria-label={`Reordenar ${subject.name || 'asignatura'}`}
          title="Arrastra para reordenar"
          className="absolute right-2 top-2 flex size-10 cursor-grab touch-none items-center justify-center rounded-lg text-faint transition hover:bg-surface-2 hover:text-ink active:cursor-grabbing"
          {...attributes}
          {...listeners}
        >
          <GripVertical className="size-4" />
        </button>
      )}
    </li>
  );
}

function ArchivedRow({ subject }: { subject: Subject }) {
  const restore = (id: ID) => {
    const current = useData.getState().subjects.find((s) => s.id === id);
    if (!current) return;
    saveSubject({ ...current, archived: false });
    toast(`«${current.name}» vuelve a estar activa`, { type: 'success' });
  };
  return (
    <li className="flex items-center gap-3 px-3 py-2.5 sm:px-4">
      <Link to={`/asignaturas/${subject.id}`} className="flex min-w-0 flex-1 items-center gap-3 opacity-80 transition hover:opacity-100">
        <SubjectAvatar color={subject.color} icon={subject.icon} size={36} />
        <span className="min-w-0">
          <span className="block truncate text-sm font-medium text-ink">{subject.name || 'Sin nombre'}</span>
          <span className="block truncate text-xs text-muted">
            {subject.teacher || 'Sin profesor/a'} · {pluralize(subject.topics.length, 'tema', 'temas')}
          </span>
        </span>
      </Link>
      <Button size="sm" variant="soft" icon={<ArchiveRestore className="size-3.5" />} onClick={() => restore(subject.id)} className="h-10 sm:h-8">
        Restaurar
      </Button>
    </li>
  );
}
