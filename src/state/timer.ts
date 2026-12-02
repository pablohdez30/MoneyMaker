/**
 * Temporizador Pomodoro global.
 *
 * El tiempo se calcula a partir de la hora de fin (`endsAt`), no contando
 * segundos, así que sigue siendo exacto aunque el móvil suspenda la pestaña o
 * se recargue la app. Al terminar (o detener) un bloque de concentración se
 * registra automáticamente el tiempo real de estudio.
 */
import { useEffect, useState } from 'react';
import { create } from 'zustand';
import { toISO } from '@/lib/dates';
import { playChime, showSystemNotification } from '@/lib/notify';
import type { ID } from '@/types';
import { addLog, saveSession, setSessionStatus } from './actions';
import { getData } from './store';
import { toast } from './ui';

export type TimerPhase = 'focus' | 'short' | 'long';
export type TimerStatus = 'idle' | 'running' | 'paused';

export interface TimerState {
  phase: TimerPhase;
  status: TimerStatus;
  /** Duración total de la fase actual. */
  durationMs: number;
  /** Momento en que termina la fase (solo mientras corre). */
  endsAt: number | null;
  /** Tiempo restante (cuando está parado o en pausa). */
  remainingMs: number;
  /** Bloques de concentración completados en el ciclo actual. */
  focusCount: number;
  /** Primer arranque del bloque de concentración en curso. */
  focusStartedAt: number | null;
  subjectId: ID | null;
  topicId: ID | null;
  sessionId: ID | null;
}

const STORAGE_KEY = 'aula.timer';
const MIN = 60_000;

function phaseMinutes(phase: TimerPhase): number {
  const t = getData().settings.timer;
  return phase === 'focus' ? t.focusMin : phase === 'short' ? t.shortBreakMin : t.longBreakMin;
}

function initialState(): TimerState {
  const base: TimerState = {
    phase: 'focus',
    status: 'idle',
    durationMs: 25 * MIN,
    endsAt: null,
    remainingMs: 25 * MIN,
    focusCount: 0,
    focusStartedAt: null,
    subjectId: null,
    topicId: null,
    sessionId: null,
  };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return { ...base, ...(JSON.parse(raw) as Partial<TimerState>) };
  } catch {
    /* sin almacenamiento */
  }
  return base;
}

export const useTimer = create<TimerState>(() => initialState());

useTimer.subscribe((state) => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    /* sin almacenamiento */
  }
});

export const PHASE_LABEL: Record<TimerPhase, string> = {
  focus: 'Concentración',
  short: 'Descanso corto',
  long: 'Descanso largo',
};

/** Milisegundos restantes en este instante. */
export function timerRemaining(state: TimerState = useTimer.getState(), now = Date.now()): number {
  if (state.status === 'running' && state.endsAt) return Math.max(0, state.endsAt - now);
  return Math.max(0, state.remainingMs);
}

/** Registra el tiempo de concentración realmente transcurrido. */
function logFocus(state: TimerState, elapsedMs: number, endedAt: number): number {
  const minutes = Math.round(elapsedMs / MIN);
  if (minutes < 1) return 0;
  const startedAt = state.focusStartedAt ?? endedAt - elapsedMs;
  addLog({
    subjectId: state.subjectId,
    topicId: state.topicId,
    sessionId: state.sessionId,
    date: toISO(new Date(startedAt)),
    startedAt,
    minutes,
    source: 'timer',
  });
  // Si el temporizador iba ligado a una sesión del plan, acumulamos su progreso.
  if (state.sessionId) {
    const session = getData().sessions.find((s) => s.id === state.sessionId);
    if (session && session.status !== 'done') {
      const doneMin = session.doneMin + minutes;
      if (doneMin >= session.durationMin) setSessionStatus(session.id, 'done', doneMin);
      else saveSession({ ...session, doneMin });
    }
  }
  return minutes;
}

/** Elige la duración de la fase indicada según los ajustes (o una personalizada). */
export function setTimerPhase(phase: TimerPhase, minutes?: number): void {
  const state = useTimer.getState();
  if (state.status !== 'idle') stopTimer();
  const ms = Math.max(1, minutes ?? phaseMinutes(phase)) * MIN;
  useTimer.setState({ phase, status: 'idle', durationMs: ms, remainingMs: ms, endsAt: null, focusStartedAt: null });
}

/** Cambia la duración de la fase actual (solo con el temporizador parado). */
export function setTimerMinutes(minutes: number): void {
  const state = useTimer.getState();
  if (state.status !== 'idle') return;
  const ms = Math.max(1, Math.min(600, Math.round(minutes))) * MIN;
  useTimer.setState({ durationMs: ms, remainingMs: ms });
}

export function setTimerTarget(target: { subjectId?: ID | null; topicId?: ID | null; sessionId?: ID | null }): void {
  useTimer.setState((s) => ({
    subjectId: target.subjectId !== undefined ? target.subjectId : s.subjectId,
    topicId: target.topicId !== undefined ? target.topicId : s.topicId,
    sessionId: target.sessionId !== undefined ? target.sessionId : s.sessionId,
  }));
}

export function startTimer(): void {
  const state = useTimer.getState();
  if (state.status === 'running') return;
  const now = Date.now();
  const remaining = state.remainingMs > 0 ? state.remainingMs : state.durationMs;
  useTimer.setState({
    status: 'running',
    endsAt: now + remaining,
    remainingMs: remaining,
    focusStartedAt: state.phase === 'focus' ? (state.focusStartedAt ?? now) : null,
  });
}

export function pauseTimer(): void {
  const state = useTimer.getState();
  if (state.status !== 'running') return;
  useTimer.setState({ status: 'paused', remainingMs: timerRemaining(state), endsAt: null });
}

/** Detiene y reinicia la fase. Si era concentración, guarda el tiempo estudiado hasta ahora. */
export function stopTimer(): void {
  const state = useTimer.getState();
  const elapsed = state.durationMs - timerRemaining(state);
  if (state.phase === 'focus' && state.status !== 'idle') {
    const minutes = logFocus(state, elapsed, Date.now());
    if (minutes > 0) toast(`Se han registrado ${minutes} min de estudio.`, { type: 'success' });
  }
  const ms = phaseMinutes(state.phase) * MIN;
  useTimer.setState({ status: 'idle', durationMs: ms, remainingMs: ms, endsAt: null, focusStartedAt: null });
}

/** Salta a la siguiente fase sin esperar (registra lo estudiado si procede). */
export function skipTimerPhase(): void {
  const state = useTimer.getState();
  const elapsed = state.durationMs - timerRemaining(state);
  if (state.phase === 'focus' && state.status !== 'idle') logFocus(state, elapsed, Date.now());
  advance(state, state.phase === 'focus' && elapsed >= MIN, false);
}

function advance(state: TimerState, countFocus: boolean, autoStart: boolean): void {
  const settings = getData().settings.timer;
  let phase: TimerPhase;
  let focusCount = state.focusCount;
  if (state.phase === 'focus') {
    if (countFocus) focusCount += 1;
    phase = focusCount > 0 && focusCount % Math.max(1, settings.longEvery) === 0 ? 'long' : 'short';
  } else {
    phase = 'focus';
  }
  const ms = phaseMinutes(phase) * MIN;
  const now = Date.now();
  useTimer.setState({
    phase,
    focusCount,
    durationMs: ms,
    remainingMs: ms,
    status: autoStart ? 'running' : 'idle',
    endsAt: autoStart ? now + ms : null,
    focusStartedAt: autoStart && phase === 'focus' ? now : null,
  });
}

/** Comprueba si la fase ha terminado. Lo llama un intervalo global mientras la app está abierta. */
export function tickTimer(): void {
  const state = useTimer.getState();
  if (state.status !== 'running' || !state.endsAt) return;
  const now = Date.now();
  if (now < state.endsAt) return;
  const settings = getData().settings.timer;
  const wasFocus = state.phase === 'focus';
  if (wasFocus) logFocus(state, state.durationMs, state.endsAt);
  // Si la app estuvo cerrada mucho tiempo no encadenamos fases automáticamente.
  const stale = now - state.endsAt > 5 * MIN;
  advance(state, wasFocus, settings.autoStartBreaks && !stale);
  const minutes = Math.round(state.durationMs / MIN);
  const title = wasFocus ? '¡Bloque de estudio terminado!' : 'Se acabó el descanso';
  const body = wasFocus
    ? `Has estudiado ${minutes} min. Toca un descanso.`
    : 'Cuando quieras, empieza el siguiente bloque de concentración.';
  if (!stale) {
    if (settings.sound) playChime();
    void showSystemNotification(title, { body, tag: 'aula-timer', url: '#/planificador?tab=temporizador' });
  }
  toast(wasFocus ? `Bloque terminado: ${minutes} min registrados.` : title, { type: 'success' });
}

/** Re-renderiza cada segundo con el tiempo restante. */
export function useTimerRemaining(): number {
  const state = useTimer();
  const [, force] = useState(0);
  useEffect(() => {
    if (state.status !== 'running') return;
    const id = setInterval(() => force((n) => n + 1), 500);
    return () => clearInterval(id);
  }, [state.status]);
  return timerRemaining(state);
}

export function formatClock(ms: number): string {
  const total = Math.ceil(ms / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
