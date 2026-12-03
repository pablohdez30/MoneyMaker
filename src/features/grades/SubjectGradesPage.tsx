import { useMemo } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, FlaskConical, GraduationCap, ListChecks, Plus, SlidersHorizontal } from 'lucide-react';
import { Badge, Button, Card, EmptyState, Page, Segmented, SubjectAvatar, Tabs, type TabItem } from '@/components/ui';
import { gradeContext, gradingWarnings } from '@/lib/grades';
import { useSubject } from '@/state/selectors';
import { useData } from '@/state/store';
import { openEditor } from '@/state/ui';
import type { ID } from '@/types';
import { CriteriaTab } from './CriteriaTab';
import { GradesTab, type PeriodKey } from './GradesTab';
import { SimulatorTab } from './SimulatorTab';
import { defaultPeriodId, shortPeriodName } from './shared';

type TabId = 'notas' | 'criterios' | 'simulador';
const TAB_IDS: TabId[] = ['notas', 'criterios', 'simulador'];

export default function SubjectGradesPage() {
  const { id } = useParams<{ id: string }>();
  const subject = useSubject(id);
  const courses = useData((s) => s.courses);
  const grades = useData((s) => s.grades);
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();

  const course = subject ? courses.find((c) => c.id === subject.courseId) : undefined;
  const ctx = useMemo(() => (course && subject ? gradeContext(course, subject, grades) : null), [course, subject, grades]);
  const warningCount = useMemo(() => (ctx ? gradingWarnings(ctx).length : 0), [ctx]);

  if (!subject || !course || !ctx) {
    return (
      <Page title="Notas">
        <Card>
          <EmptyState
            icon={<GraduationCap />}
            title="No se ha encontrado la asignatura"
            description="Puede que se haya eliminado o que pertenezca a otro curso."
            action={
              <Button variant="primary" onClick={() => navigate('/notas')}>
                Volver a Notas
              </Button>
            }
          />
        </Card>
      </Page>
    );
  }

  const periods = course.periods.filter((p) => subject.grading.periods[p.id]);
  const rawTab = params.get('tab') as TabId | null;
  const tab: TabId = rawTab && TAB_IDS.includes(rawTab) ? rawTab : 'notas';
  const rawEv = params.get('ev');
  const fallback = defaultPeriodId(course, subject, ctx.items);
  let periodKey: PeriodKey = rawEv === 'curso' ? 'curso' : rawEv && periods.some((p) => p.id === rawEv) ? rawEv : (fallback ?? 'curso');
  // En Criterios siempre se edita una evaluación concreta.
  if (tab === 'criterios' && periodKey === 'curso') periodKey = fallback ?? 'curso';

  const go = (next: { tab?: TabId; ev?: PeriodKey }) => {
    const p = new URLSearchParams(params);
    if (next.tab) {
      if (next.tab === 'notas') p.delete('tab');
      else p.set('tab', next.tab);
    }
    if (next.ev) p.set('ev', next.ev);
    setParams(p, { replace: true });
    if (next.tab) window.scrollTo({ top: 0 });
  };

  const tabs: TabItem<TabId>[] = [
    { id: 'notas', label: 'Notas', icon: <ListChecks /> },
    {
      id: 'criterios',
      label: 'Criterios',
      icon: <SlidersHorizontal />,
      badge: warningCount > 0 ? <Badge tone="warn">{warningCount}</Badge> : undefined,
    },
    { id: 'simulador', label: 'Simulador', icon: <FlaskConical /> },
  ];

  const addGrade = () => {
    const periodId: ID | null = periodKey === 'curso' ? fallback : periodKey;
    if (!periodId) {
      go({ tab: 'criterios' });
      return;
    }
    const categoryId = subject.grading.periods[periodId]?.categories[0]?.id ?? null;
    openEditor({ kind: 'grade', defaults: { subjectId: subject.id, periodId, categoryId } });
  };

  const options = [
    ...periods.map((p) => ({
      value: p.id as PeriodKey,
      label: (
        <>
          <span className="sm:hidden">{shortPeriodName(p.name)}</span>
          <span className="hidden sm:inline">{p.name}</span>
        </>
      ),
      title: p.name,
    })),
    ...(tab !== 'criterios'
      ? [
          {
            value: 'curso' as PeriodKey,
            label: (
              <>
                <span className="sm:hidden">Curso</span>
                <span className="hidden sm:inline">Curso completo</span>
              </>
            ),
            title: 'Nota final del curso',
          },
        ]
      : []),
  ];

  return (
    <Page
      title={
        <span className="flex items-center gap-2.5">
          <Link
            to="/notas"
            aria-label="Volver a Notas"
            title="Volver a Notas"
            className="-ml-1.5 inline-flex size-9 shrink-0 items-center justify-center rounded-lg text-muted transition hover:bg-surface-2 hover:text-ink"
          >
            <ArrowLeft className="size-5" />
          </Link>
          <span className="hidden shrink-0 sm:inline-flex">
            <SubjectAvatar color={subject.color} icon={subject.icon} size={34} />
          </span>
          <span className="line-clamp-2 min-w-0">{subject.name || 'Sin nombre'}</span>
        </span>
      }
      subtitle={[course.name, subject.teacher].filter(Boolean).join(' · ')}
      actions={
        <Button variant="primary" size="sm" icon={<Plus className="size-4" />} onClick={addGrade} aria-label="Añadir nota">
          <span className="hidden sm:inline">Añadir nota</span>
        </Button>
      }
      toolbar={<Tabs tabs={tabs} value={tab} onChange={(t) => go({ tab: t })} />}
    >
      {periods.length === 0 ? (
        <Card>
          <EmptyState
            icon={<SlidersHorizontal />}
            title="El curso no tiene evaluaciones"
            description="Añade las evaluaciones del curso (1.ª, 2.ª, 3.ª…) en Ajustes para poder apuntar notas."
            action={
              <Button variant="primary" onClick={() => navigate('/ajustes?seccion=curso')}>
                Ir a Ajustes del curso
              </Button>
            }
          />
        </Card>
      ) : (
        <div className="space-y-4">
          <Segmented
            ariaLabel="Evaluación"
            value={periodKey}
            onChange={(ev) => go({ ev })}
            options={options}
            className="max-w-full"
          />
          {tab === 'notas' && (
            <GradesTab
              ctx={ctx}
              periodKey={periodKey}
              onPeriodChange={(ev) => go({ ev })}
              onOpenCriteria={(pid) => go({ tab: 'criterios', ev: pid })}
              onOpenSimulator={() => go({ tab: 'simulador' })}
            />
          )}
          {tab === 'criterios' && periodKey !== 'curso' && <CriteriaTab key={subject.id} ctx={ctx} periodId={periodKey} />}
          {tab === 'simulador' && <SimulatorTab key={subject.id} ctx={ctx} periodKey={periodKey} />}
        </div>
      )}
    </Page>
  );
}
