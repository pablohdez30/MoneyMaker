/**
 * Plan de estudio: generación, aplicación y modo automático.
 *
 *  - `previewPlan()` calcula el plan sin tocar nada (para ver si es viable).
 *  - `applyPlan()` lo calcula y sustituye las sesiones automáticas pendientes.
 *  - En modo automático (`settings.planner.mode === 'auto'`) el plan se rehace
 *    solo cuando cambia algo que le afecta: exámenes, temario, disponibilidad,
 *    clases y eventos, sesiones hechas o no completadas… y cada día nuevo.
 *
 * Para saber si el plan está al día se guarda una «firma» de todo lo que
 * influye en él; si la firma actual difiere de la del último plan aplicado,
 * el plan está desactualizado.
 */
import { create } from 'zustand';
import { nowHHMM, todayISO } from '@/lib/dates';
import { generatePlan, type PlanResult } from '@/lib/planner';
import type { AppData, ISODate } from '@/types';
import { replaceAutoSessions } from './actions';
import { getData, useData } from './store';

const SIG_KEY = 'aula.plan.sig';

interface PlanState {
  /** Resultado del último plan aplicado en este dispositivo (null si aún no se ha generado ninguno aquí). */
  result: PlanResult | null;
  appliedAt: number | null;
  /** Firma de los datos con los que se aplicó el último plan. */
  appliedSig: string | null;
}

function readSig(): string | null {
  try {
    return localStorage.getItem(SIG_KEY);
  } catch {
    return null;
  }
}

export const usePlan = create<PlanState>(() => ({ result: null, appliedAt: null, appliedSig: readSig() }));

/** Resumen compacto de todo lo que influye en el plan. */
export function planSignature(data: AppData, today: ISODate = todayISO()): string {
  const p = data.settings.planner;
  const parts: unknown[] = [
    today,
    p,
    data.courses.map((c) => [c.id, c.scaleMax, c.startDate, c.endDate]),
    data.subjects
      .filter((s) => !s.archived)
      .map((s) => [
        s.id,
        s.name,
        s.difficulty,
        s.targetGrade,
        s.defaultTopicMin,
        s.topics.map((t) => [t.id, t.name, t.status, t.estMin]),
        s.schedule.map((h) => [h.weekday, h.start, h.end]),
      ]),
    data.exams
      .filter((e) => e.date >= today)
      .map((e) => [e.id, e.title, e.subjectId, e.date, e.time, e.durationMin, e.topicIds, e.targetGrade, e.planEnabled]),
    data.events
      .filter((e) => !e.allDay && (e.recurrence || e.date >= today))
      .map((e) => [e.id, e.date, e.startTime, e.endTime, e.recurrence, e.exceptions]),
    p.includeTasks
      ? data.tasks
          .filter((t) => t.durationMin && t.dueDate && t.dueDate >= today && t.status !== 'done')
          .map((t) => [t.id, t.title, t.subjectId, t.startDate, t.dueDate, t.durationMin, t.subtasks.filter((s) => s.done).length, t.subtasks.length])
      : null,
    // Sesiones que el planificador respeta: hechas, a medias o fijadas a mano.
    data.sessions
      .filter((s) => s.status === 'done' || s.doneMin > 0 || (s.status === 'planned' && (s.locked || !s.auto) && s.date >= today))
      .map((s) => [s.id, s.date, s.startTime, s.durationMin, s.doneMin, s.status, s.kind, s.topicId, s.examId, s.taskId]),
    // Sesiones automáticas de días pasados que se quedaron sin hacer.
    data.sessions.filter((s) => s.auto && !s.locked && s.status === 'planned' && s.date < today).map((s) => s.id),
  ];
  return JSON.stringify(parts);
}

/** Calcula el plan con los datos actuales, sin aplicarlo. */
export function previewPlan(): PlanResult {
  return generatePlan({ data: getData(), today: todayISO(), now: nowHHMM() });
}

/** Genera el plan y sustituye las sesiones automáticas pendientes. */
export function applyPlan(): PlanResult {
  const today = todayISO();
  const result = generatePlan({ data: getData(), today, now: nowHHMM() });
  replaceAutoSessions(result.sessions);
  // La firma se calcula DESPUÉS de aplicar, con los datos ya actualizados.
  const sig = planSignature(getData(), today);
  try {
    localStorage.setItem(SIG_KEY, sig);
  } catch {
    /* sin almacenamiento local: el plan se recalculará la próxima vez */
  }
  usePlan.setState({ result, appliedAt: Date.now(), appliedSig: sig });
  return result;
}

/** ¿Han cambiado los datos desde que se aplicó el último plan? */
export function isPlanStale(data: AppData = getData(), appliedSig: string | null = usePlan.getState().appliedSig): boolean {
  if (!hasPlannableWork(data) && !data.sessions.some((s) => s.auto && s.status === 'planned')) return false;
  return appliedSig !== planSignature(data);
}

/** Hook: true si el plan no refleja los datos actuales. */
export function usePlanStale(): boolean {
  const appliedSig = usePlan((s) => s.appliedSig);
  const data = useData();
  return data.ready ? isPlanStale(data, appliedSig) : false;
}

function hasPlannableWork(data: AppData): boolean {
  const today = todayISO();
  if (data.exams.some((e) => e.planEnabled && e.date > today)) return true;
  return data.settings.planner.includeTasks && data.tasks.some((t) => !!t.durationMin && !!t.dueDate && t.dueDate >= today && t.status !== 'done');
}

/**
 * Activa el modo automático: vigila los datos y rehace el plan cuando hace
 * falta. Devuelve la función para detenerlo.
 */
export function startAutoPlan(): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;

  const check = () => {
    timer = null;
    const data = getData();
    if (!data.ready || data.settings.planner.mode !== 'auto') return;
    if (!isPlanStale(data)) return;
    try {
      applyPlan();
    } catch (err) {
      console.error('[plan] No se pudo actualizar el plan automático', err);
    }
  };
  const schedule = (delay: number) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(check, delay);
  };

  schedule(1500);
  const unsubscribe = useData.subscribe(() => schedule(1200));
  // Al volver a la app (p. ej. al día siguiente) se comprueba de nuevo.
  const onVisible = () => {
    if (document.visibilityState === 'visible') schedule(400);
  };
  document.addEventListener('visibilitychange', onVisible);
  const interval = setInterval(() => schedule(0), 10 * 60_000);

  return () => {
    if (timer) clearTimeout(timer);
    unsubscribe();
    document.removeEventListener('visibilitychange', onVisible);
    clearInterval(interval);
  };
}
