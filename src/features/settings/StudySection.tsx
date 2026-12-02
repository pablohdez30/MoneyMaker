import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, CalendarClock, ChevronRight, Coffee, GraduationCap, Target, Timer } from 'lucide-react';
import { NumberInput, Switch } from '@/components/ui';
import { fmtDuration, WEEKDAY_NAMES } from '@/lib/dates';
import { updateSettings } from '@/state/actions';
import { useCourseSubjects } from '@/state/selectors';
import { useData } from '@/state/store';
import { setTimerPhase, useTimer } from '@/state/timer';
import type { PlannerSettings, TimerSettings } from '@/types';
import { Row, Section } from './common';

function LinkRow({ to, icon, label, description }: { to: string; icon: ReactNode; label: string; description: string }) {
  return (
    <Link to={to} className="flex items-center gap-3 border-t border-line py-3 transition first:border-t-0 first:pt-0 last:pb-0 hover:opacity-80">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-surface-2 text-muted [&>svg]:size-[18px]">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-ink">{label}</span>
        <span className="block text-xs text-muted">{description}</span>
      </span>
      <ChevronRight className="size-4 shrink-0 text-faint" />
    </Link>
  );
}

export function StudySection() {
  const planner = useData((s) => s.settings.planner);
  const timer = useData((s) => s.settings.timer);
  const subjects = useCourseSubjects();
  const patchPlanner = (p: Partial<PlannerSettings>) => updateSettings((s) => ({ ...s, planner: { ...s.planner, ...p } }));
  const patchTimer = (p: Partial<TimerSettings>) => {
    updateSettings((s) => ({ ...s, timer: { ...s.timer, ...p } }));
    // Si el temporizador está parado, adopta la nueva duración al momento.
    if (useTimer.getState().status === 'idle') setTimerPhase(useTimer.getState().phase);
  };

  const weekTotal = [1, 2, 3, 4, 5, 6, 7].reduce((t, d) => t + Math.min(planner.weekly[d]?.minutes ?? 0, planner.maxDailyMin), 0);
  const restDays = [1, 2, 3, 4, 5, 6, 7].filter((d) => (planner.weekly[d]?.minutes ?? 0) === 0).map((d) => WEEKDAY_NAMES[d - 1]);

  return (
    <>
      <Section title="Horas disponibles y descansos" description="El planificador reparte el estudio según el tiempo que tienes cada día.">
        <div className="mb-3 grid grid-cols-2 gap-2 text-center sm:grid-cols-3">
          <div className="rounded-xl bg-surface-2 px-3 py-2.5">
            <p className="text-base font-semibold text-ink">{fmtDuration(weekTotal)}</p>
            <p className="text-[11px] text-muted">disponibles por semana</p>
          </div>
          <div className="rounded-xl bg-surface-2 px-3 py-2.5">
            <p className="text-base font-semibold text-ink">{fmtDuration(planner.maxDailyMin)}</p>
            <p className="text-[11px] text-muted">máximo al día</p>
          </div>
          <div className="col-span-2 rounded-xl bg-surface-2 px-3 py-2.5 sm:col-span-1">
            <p className="truncate text-base font-semibold capitalize text-ink">{restDays.length ? restDays.join(', ') : 'Ninguno'}</p>
            <p className="text-[11px] text-muted">días de descanso</p>
          </div>
        </div>
        <LinkRow
          to="/planificador?tab=disponibilidad"
          icon={<CalendarClock />}
          label="Disponibilidad, días de descanso y ritmo"
          description="Horas por día, franja horaria, fechas libres, repasos y simulacros"
        />
        <Row label="Máximo de estudio al día" description="El planificador nunca supera este límite, para evitar sobrecargas." stack>
          <NumberInput
            value={planner.maxDailyMin}
            onChange={(n) => n !== null && n >= 15 && n <= 900 && patchPlanner({ maxDailyMin: Math.round(n) })}
            min={15}
            max={900}
            decimals={0}
            suffix="min"
            className="w-28"
            aria-label="Máximo de minutos al día"
          />
        </Row>
        <Row label="Duración de cada sesión" stack>
          <NumberInput
            value={planner.sessionMin}
            onChange={(n) => n !== null && n >= 15 && n <= 180 && patchPlanner({ sessionMin: Math.round(n) })}
            min={15}
            max={180}
            decimals={0}
            suffix="min"
            className="w-28"
            aria-label="Duración de cada sesión"
          />
        </Row>
        <Row label="Descanso entre sesiones" stack>
          <NumberInput
            value={planner.breakMin}
            onChange={(n) => n !== null && n >= 0 && n <= 60 && patchPlanner({ breakMin: Math.round(n) })}
            min={0}
            max={60}
            decimals={0}
            suffix="min"
            className="w-28"
            aria-label="Descanso entre sesiones"
          />
        </Row>
      </Section>

      <Section title="Temporizador (Pomodoro)">
        <Row label="Enfoque" stack>
          <NumberInput value={timer.focusMin} onChange={(n) => n !== null && n >= 1 && n <= 180 && patchTimer({ focusMin: Math.round(n) })} min={1} max={180} decimals={0} suffix="min" className="w-28" aria-label="Minutos de enfoque" />
        </Row>
        <Row label="Descanso corto" stack>
          <NumberInput value={timer.shortBreakMin} onChange={(n) => n !== null && n >= 1 && n <= 60 && patchTimer({ shortBreakMin: Math.round(n) })} min={1} max={60} decimals={0} suffix="min" className="w-28" aria-label="Minutos de descanso corto" />
        </Row>
        <Row label="Descanso largo" description={`Cada ${timer.longEvery} bloques de enfoque.`} stack>
          <NumberInput value={timer.longBreakMin} onChange={(n) => n !== null && n >= 1 && n <= 90 && patchTimer({ longBreakMin: Math.round(n) })} min={1} max={90} decimals={0} suffix="min" className="w-28" aria-label="Minutos de descanso largo" />
        </Row>
        <Row label="Empezar los descansos automáticamente">
          <Switch checked={timer.autoStartBreaks} onChange={(autoStartBreaks) => patchTimer({ autoStartBreaks })} />
        </Row>
        <Row label="Sonido al terminar cada fase">
          <Switch checked={timer.sound} onChange={(sound) => patchTimer({ sound })} />
        </Row>
        <LinkRow to="/planificador?tab=temporizador" icon={<Timer />} label="Abrir el temporizador" description="Elige asignatura y registra el tiempo real de estudio" />
      </Section>

      <Section title="Asignaturas, criterios y objetivos" description={`${subjects.length} ${subjects.length === 1 ? 'asignatura' : 'asignaturas'} en el curso activo.`}>
        <LinkRow to="/asignaturas" icon={<BookOpen />} label="Asignaturas" description="Color, icono, profesor, temario, dificultad y horario de clases" />
        <LinkRow to="/notas" icon={<GraduationCap />} label="Criterios de evaluación" description="Categorías, porcentajes, mínimos y recuperaciones de cada asignatura" />
        <LinkRow to="/asignaturas" icon={<Target />} label="Objetivos de nota" description="La nota que quieres en cada asignatura (se edita en su ficha)" />
        <LinkRow to="/ajustes?seccion=curso" icon={<Coffee />} label="Curso, evaluaciones y redondeo" description="Escala de notas, aprobado, decimales y trimestres" />
      </Section>
    </>
  );
}
