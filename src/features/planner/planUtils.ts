/** Lógica compartida por las pestañas del planificador. */
import { useMemo } from 'react';
import { addDaysISO, fmtDuration, minToTime, timeToMin, todayISO } from '@/lib/dates';
import { pluralize } from '@/lib/format';
import { missedSessions, type GoalReport, type PlanResult } from '@/lib/planner';
import { setSessionStatus, updateSettings } from '@/state/actions';
import { applyPlan, previewPlan, usePlan, usePlanStale } from '@/state/plan';
import { getData, useData } from '@/state/store';
import { setTimerPhase, setTimerTarget, startTimer, stopTimer, useTimer } from '@/state/timer';
import { confirmDialog, toast } from '@/state/ui';
import type { PlannerSettings, StudySession } from '@/types';

export type PlannerTab = 'plan' | 'objetivos' | 'disponibilidad' | 'temporizador';

export const PLANNER_TABS: PlannerTab[] = ['plan', 'objetivos', 'disponibilidad', 'temporizador'];

/** Minutos realmente hechos de una sesión. */
export function doneMinutes(s: StudySession): number {
  return s.status === 'done' ? s.doneMin || s.durationMin : s.doneMin;
}

/** «17:00 – 17:50» o null si la sesión no tiene hora. */
export function sessionTimeLabel(s: Pick<StudySession, 'startTime' | 'durationMin'>): string | null {
  if (!s.startTime) return null;
  const end = timeToMin(s.startTime) + s.durationMin;
  return `${s.startTime} – ${end >= 24 * 60 ? '24:00' : minToTime(end)}`;
}

export function sortSessions(list: StudySession[]): StudySession[] {
  return [...list].sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      (a.startTime ?? '99:99').localeCompare(b.startTime ?? '99:99') ||
      a.createdAt - b.createdAt ||
      a.id.localeCompare(b.id),
  );
}

export const REPORT_STATUS: Record<GoalReport['status'], { label: string; tone: 'ok' | 'warn' | 'danger' | 'neutral'; rank: number }> = {
  no_time: { label: 'Sin tiempo', tone: 'danger', rank: 0 },
  impossible: { label: 'No es realista', tone: 'danger', rank: 1 },
  tight: { label: 'Ajustado', tone: 'warn', rank: 2 },
  ok: { label: 'Viable', tone: 'ok', rank: 3 },
  done: { label: 'Al día', tone: 'neutral', rank: 4 },
};

export interface PlanView {
  /** Plan con el que se muestran la viabilidad y la carga de cada día. */
  result: PlanResult | null;
  /** Los datos han cambiado desde el último plan aplicado. */
  stale: boolean;
  /** `result` es una simulación (lo que saldría al generar ahora), no el plan aplicado. */
  preview: boolean;
}

/**
 * Viabilidad del plan: si el plan aplicado está al día se usa su resultado; si
 * no, se calcula (sin aplicar nada) lo que saldría al generarlo ahora.
 */
export function usePlanView(): PlanView {
  const applied = usePlan((s) => s.result);
  const stale = usePlanStale();
  const data = useData();
  const { ready, sessions, exams, subjects, events, tasks, courses } = data;
  const planner = data.settings.planner;
  return useMemo(() => {
    if (!ready) return { result: null, stale: false, preview: false };
    if (applied && !stale) return { result: applied, stale, preview: false };
    try {
      return { result: previewPlan(), stale, preview: true };
    } catch (err) {
      console.error('[planificador] No se pudo calcular el plan', err);
      return { result: null, stale, preview: true };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, applied, stale, sessions, exams, subjects, events, tasks, courses, planner]);
}

/** Genera y aplica el plan, avisando del resultado. */
export function runPlan(opts: { quiet?: boolean } = {}): PlanResult | null {
  try {
    const result = applyPlan();
    if (!opts.quiet) {
      const n = result.sessions.length;
      const bad = result.reports.filter((r) => r.status === 'impossible' || r.status === 'no_time').length;
      if (result.reports.length === 0) {
        toast('No hay exámenes futuros que planificar.', { type: 'info' });
      } else if (bad > 0) {
        toast(`Plan actualizado: ${pluralize(n, 'sesión', 'sesiones')} (${fmtDuration(result.totalMin)}). No todo cabe: revisa los avisos.`, {
          type: 'warning',
          duration: 5200,
        });
      } else if (n === 0) {
        toast('Plan actualizado: no queda trabajo por planificar.', { type: 'success' });
      } else {
        toast(`Plan actualizado: ${pluralize(n, 'sesión', 'sesiones')} · ${fmtDuration(result.totalMin)} de estudio.`, { type: 'success' });
      }
    }
    return result;
  } catch (err) {
    console.error('[planificador] Error al generar el plan', err);
    toast('No se ha podido generar el plan.', { type: 'error' });
    return null;
  }
}

/**
 * Reorganiza: lo que quedó sin hacer en días anteriores se da por no hecho
 * (conservando los minutos que sí se hicieron) y su trabajo se reparte de nuevo.
 */
export function reorganize(opts: { quiet?: boolean } = {}): PlanResult | null {
  const today = todayISO();
  for (const s of missedSessions(getData().sessions, today)) {
    // Las automáticas las marca el propio plan; aquí, las fijadas o añadidas a mano.
    if (!s.auto || s.locked) setSessionStatus(s.id, 'skipped', s.doneMin);
  }
  return runPlan(opts);
}

/** Tras cambiar el progreso de una sesión: en automático se reorganiza ya; en manual se ofrece. */
export function afterProgressChange(message: string): void {
  if (getData().settings.planner.mode === 'auto') {
    const result = runPlan({ quiet: true });
    toast(result ? `${message} El resto del plan se ha reorganizado.` : message, { type: 'success' });
  } else {
    toast(message, { type: 'success', action: { label: 'Reorganizar', onClick: () => void reorganize() } });
  }
}

export function setPlanner(patch: Partial<PlannerSettings>): void {
  updateSettings((s) => ({ ...s, planner: { ...s.planner, ...patch } }));
}

/** Arranca el temporizador sobre una sesión del plan. Devuelve false si el usuario cancela. */
export async function startTimerOnSession(session: StudySession): Promise<boolean> {
  const current = useTimer.getState();
  if (current.status !== 'idle' && current.sessionId !== session.id) {
    const ok = await confirmDialog({
      title: 'Ya hay un temporizador en marcha',
      message: 'Se detendrá (guardando el tiempo estudiado hasta ahora) para empezar con esta sesión.',
      confirmLabel: 'Cambiar de sesión',
    });
    if (!ok) return false;
    stopTimer();
  }
  const state = useTimer.getState();
  if (state.status === 'idle' || state.phase !== 'focus') setTimerPhase('focus');
  setTimerTarget({ sessionId: session.id, subjectId: session.subjectId, topicId: session.topicId });
  if (useTimer.getState().status !== 'running') startTimer();
  return true;
}

/** Semana (lunes a domingo) que contiene la fecha. */
export function weekRange(monday: string): { from: string; to: string } {
  return { from: monday, to: addDaysISO(monday, 6) };
}
