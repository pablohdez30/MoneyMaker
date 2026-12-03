import { useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CalendarClock, Plus, SlidersHorizontal, Target, Timer } from 'lucide-react';
import { Button, Page, Tabs } from '@/components/ui';
import { todayISO } from '@/lib/dates';
import { useData } from '@/state/store';
import { formatClock, useTimer, useTimerRemaining } from '@/state/timer';
import { openEditor } from '@/state/ui';
import { AvailabilityTab } from './AvailabilityTab';
import { GoalsTab } from './GoalsTab';
import { PlanTab } from './PlanTab';
import { TimerTab } from './TimerTab';
import { PLANNER_TABS, type PlannerTab } from './planUtils';

export default function PlannerPage() {
  const [params, setParams] = useSearchParams();
  const raw = params.get('tab');
  const tab: PlannerTab = PLANNER_TABS.includes(raw as PlannerTab) ? (raw as PlannerTab) : 'plan';
  const goTab = useCallback(
    (next: PlannerTab) => {
      setParams(next === 'plan' ? {} : { tab: next }, { replace: true });
      window.scrollTo({ top: 0 });
    },
    [setParams],
  );

  const mode = useData((s) => s.settings.planner.mode);
  const today = todayISO();
  const examCount = useData((s) => s.exams.filter((e) => e.date >= today).length);
  const timerStatus = useTimer((s) => s.status);
  const remaining = useTimerRemaining();

  return (
    <Page
      title="Planificador"
      subtitle={mode === 'auto' ? 'Plan de estudio automático' : 'Plan de estudio manual'}
      actions={
        tab === 'plan' ? (
          <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => openEditor({ kind: 'session', defaults: { date: today } })}>
            <span className="hidden sm:inline">Añadir sesión</span>
            <span className="sm:hidden">Sesión</span>
          </Button>
        ) : undefined
      }
      toolbar={
        <Tabs<PlannerTab>
          value={tab}
          onChange={goTab}
          tabs={[
            { id: 'plan', label: 'Plan', icon: <CalendarClock className="hidden sm:block" /> },
            {
              id: 'objetivos',
              label: 'Objetivos',
              icon: <Target className="hidden sm:block" />,
              badge:
                examCount > 0 ? (
                  <span className="tabular hidden rounded-md bg-surface-2 px-1.5 text-[11px] text-muted sm:inline">{examCount}</span>
                ) : undefined,
            },
            {
              id: 'disponibilidad',
              label: (
                <>
                  <span className="sm:hidden">Horas</span>
                  <span className="hidden sm:inline">Disponibilidad</span>
                </>
              ),
              icon: <SlidersHorizontal className="hidden sm:block" />,
            },
            {
              id: 'temporizador',
              label: 'Temporizador',
              icon: <Timer className="hidden sm:block" />,
              badge:
                timerStatus !== 'idle' && tab !== 'temporizador' ? (
                  <span className="tabular hidden rounded-md bg-accent/10 px-1.5 text-[11px] font-semibold text-accent sm:inline">
                    {formatClock(remaining)}
                  </span>
                ) : undefined,
            },
          ]}
        />
      }
    >
      <div key={tab} className="animate-fade-in">
        {tab === 'plan' && <PlanTab goTab={goTab} />}
        {tab === 'objetivos' && <GoalsTab goTab={goTab} />}
        {tab === 'disponibilidad' && <AvailabilityTab />}
        {tab === 'temporizador' && <TimerTab />}
      </div>
    </Page>
  );
}
