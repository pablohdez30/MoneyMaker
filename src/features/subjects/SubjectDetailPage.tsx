import { useMemo } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Archive, ArchiveRestore, ChevronLeft, MoreHorizontal, Pencil, SearchX, Trash2 } from 'lucide-react';
import { Banner, Button, EmptyState, IconButton, Menu, Page, SubjectAvatar, Tabs, type TabItem } from '@/components/ui';
import { todayISO } from '@/lib/dates';
import { deleteSubject, saveSubject } from '@/state/actions';
import { useSubject, useSubjectGrades } from '@/state/selectors';
import { getData, useData } from '@/state/store';
import { confirmDialog, openEditor, toast } from '@/state/ui';
import { ExamsTab, TasksTab } from './ListTabs';
import { GradesTab, OverviewTab, type SubjectTab } from './OverviewTab';
import { ScheduleTab } from './ScheduleTab';
import { TopicsTab } from './TopicsTab';

const TAB_IDS: SubjectTab[] = ['resumen', 'temario', 'horario', 'examenes', 'tareas', 'notas'];

function Count({ n }: { n: number }) {
  if (n <= 0) return null;
  return (
    <span className="tabular rounded-full bg-surface-2 px-1.5 py-px text-[11px] font-semibold leading-4 text-muted">{n}</span>
  );
}

export default function SubjectDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const subject = useSubject(id);
  const courses = useData((s) => s.courses);
  const exams = useData((s) => s.exams);
  const tasks = useData((s) => s.tasks);
  const summary = useSubjectGrades(subject);
  const course = useMemo(() => courses.find((c) => c.id === subject?.courseId) ?? null, [courses, subject?.courseId]);

  const requested = params.get('tab') as SubjectTab | null;
  const tab: SubjectTab = requested && TAB_IDS.includes(requested) ? requested : 'resumen';
  const setTab = (next: SubjectTab) => {
    const p = new URLSearchParams(params);
    if (next === 'resumen') p.delete('tab');
    else p.set('tab', next);
    setParams(p, { replace: true });
    window.scrollTo({ top: 0 });
  };

  if (!subject) {
    return (
      <Page title="Asignatura">
        <div className="rounded-2xl border border-dashed border-line-strong bg-surface">
          <EmptyState
            icon={<SearchX />}
            title="Asignatura no encontrada"
            description="Puede que se haya eliminado o que el enlace no sea correcto."
            action={
              <Link
                to="/asignaturas"
                className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-accent px-3.5 text-sm font-medium text-accent-fg shadow-card transition hover:brightness-110"
              >
                <ChevronLeft className="size-4" aria-hidden />
                Volver a asignaturas
              </Link>
            }
          />
        </div>
      </Page>
    );
  }

  const today = todayISO();
  const upcomingExams = exams.filter((e) => e.subjectId === subject.id && e.date >= today).length;
  const pendingTasks = tasks.filter((t) => t.subjectId === subject.id && t.status !== 'done').length;

  const tabs: TabItem<SubjectTab>[] = [
    { id: 'resumen', label: 'Resumen' },
    { id: 'temario', label: 'Temario', badge: <Count n={subject.topics.length} /> },
    { id: 'horario', label: 'Horario', badge: <Count n={subject.schedule.length} /> },
    { id: 'examenes', label: 'Exámenes', badge: <Count n={upcomingExams} /> },
    { id: 'tareas', label: 'Tareas', badge: <Count n={pendingTasks} /> },
    { id: 'notas', label: 'Notas' },
  ];

  const toggleArchive = () => {
    const latest = getData().subjects.find((s) => s.id === subject.id);
    if (!latest) return;
    saveSubject({ ...latest, archived: !latest.archived });
    toast(latest.archived ? `«${latest.name}» vuelve a estar activa` : `«${latest.name}» archivada`, {
      type: 'success',
      action: latest.archived
        ? undefined
        : {
            label: 'Deshacer',
            onClick: () => {
              const again = getData().subjects.find((s) => s.id === subject.id);
              if (again) saveSubject({ ...again, archived: false });
            },
          },
    });
  };

  const remove = async () => {
    const data = getData();
    const grades = data.grades.filter((g) => g.subjectId === subject.id).length;
    const examCount = data.exams.filter((e) => e.subjectId === subject.id).length;
    const ok = await confirmDialog({
      title: `¿Eliminar «${subject.name || 'esta asignatura'}»?`,
      message:
        `Se borrarán su temario, su horario, ${grades === 1 ? '1 nota' : `${grades} notas`}, ` +
        `${examCount === 1 ? '1 examen' : `${examCount} exámenes`} y las sesiones de estudio pendientes.\n\n` +
        'Las tareas y los eventos se conservan, pero quedarán sin asignatura. Esta acción no se puede deshacer.\n\n' +
        'Si solo quieres dejar de verla, archívala.',
      confirmLabel: 'Eliminar',
      danger: true,
    });
    if (!ok) return;
    deleteSubject(subject.id);
    toast('Asignatura eliminada', { type: 'success' });
    navigate('/asignaturas', { replace: true });
  };

  return (
    <Page
      title={
        <span className="flex items-center gap-2">
          <Link
            to="/asignaturas"
            aria-label="Volver a asignaturas"
            title="Volver a asignaturas"
            className="-ml-2.5 inline-flex size-10 shrink-0 items-center justify-center rounded-lg text-muted transition hover:bg-surface-2 hover:text-ink"
          >
            <ChevronLeft className="size-5" />
          </Link>
          <span className="hidden shrink-0 sm:inline-flex">
            <SubjectAvatar color={subject.color} icon={subject.icon} size={40} />
          </span>
          {/* En móvil el nombre puede ocupar dos líneas; en pantallas anchas se corta con puntos suspensivos. */}
          <span className="line-clamp-2 min-w-0 whitespace-normal text-[20px] leading-[1.15] sm:hidden">
            {subject.name || 'Sin nombre'}
          </span>
          <span className="hidden min-w-0 truncate sm:block">{subject.name || 'Sin nombre'}</span>
        </span>
      }
      subtitle={
        <span className="flex items-center gap-1.5">
          <span className="size-2 shrink-0 rounded-full sm:hidden" style={{ backgroundColor: subject.color }} aria-hidden />
          <span className="truncate">
            {subject.teacher || 'Sin profesor/a'}
            {course && <span className="hidden sm:inline"> · {course.name}</span>}
          </span>
        </span>
      }
      actions={
        <>
          <span className="hidden sm:block">
            <Button icon={<Pencil className="size-4" />} onClick={() => openEditor({ kind: 'subject', id: subject.id })}>
              Editar
            </Button>
          </span>
          <Menu
            items={[
              { label: 'Editar asignatura', icon: <Pencil />, onClick: () => openEditor({ kind: 'subject', id: subject.id }) },
              {
                label: subject.archived ? 'Restaurar' : 'Archivar',
                icon: subject.archived ? <ArchiveRestore /> : <Archive />,
                onClick: toggleArchive,
              },
              { label: 'Eliminar…', icon: <Trash2 />, onClick: () => void remove(), danger: true, separator: true },
            ]}
          >
            {(props) => (
              <IconButton label="Más acciones" {...props}>
                <MoreHorizontal className="size-5" />
              </IconButton>
            )}
          </Menu>
        </>
      }
      toolbar={<Tabs tabs={tabs} value={tab} onChange={setTab} />}
    >
      {subject.archived && (
        <Banner
          tone="warn"
          title="Asignatura archivada"
          className="mb-4"
          action={
            <Button size="sm" variant="soft" className="h-10 sm:h-8" onClick={toggleArchive}>
              Restaurar
            </Button>
          }
        >
          No aparece en la lista, ni en los selectores, ni en la media del curso.
        </Banner>
      )}

      <div key={tab} className="animate-fade-in">
        {tab === 'resumen' && <OverviewTab subject={subject} course={course} summary={summary} onTab={setTab} />}
        {tab === 'temario' && <TopicsTab subject={subject} />}
        {tab === 'horario' && <ScheduleTab subject={subject} />}
        {tab === 'examenes' && <ExamsTab subject={subject} course={course} />}
        {tab === 'tareas' && <TasksTab subject={subject} />}
        {tab === 'notas' && <GradesTab subject={subject} course={course} summary={summary} />}
      </div>
    </Page>
  );
}
