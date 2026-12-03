import { useMemo, useState } from 'react';
import { BellRing, Pause, Pencil, Play, Plus, Settings2, SkipForward, Square, Trash2 } from 'lucide-react';
import { Badge, Banner, Button, Card, CardTitle, Field, IconButton, NumberInput, ProgressRing, Segmented, Select, SubjectSelect, Switch, cx } from '@/components/ui';
import { addDaysISO, capitalize, fmtDate, fmtDuration, friendlyDate, todayISO } from '@/lib/dates';
import { pluralize } from '@/lib/format';
import { isIOS, isStandalone, notificationPermission, requestNotificationPermission, type PermissionState } from '@/lib/notify';
import { addLog, deleteLog, updateSettings } from '@/state/actions';
import { useSubjectMap } from '@/state/selectors';
import { useData } from '@/state/store';
import {
  PHASE_LABEL,
  formatClock,
  pauseTimer,
  setTimerMinutes,
  setTimerPhase,
  setTimerTarget,
  skipTimerPhase,
  startTimer,
  stopTimer,
  useTimer,
  useTimerRemaining,
  type TimerPhase,
} from '@/state/timer';
import { openEditor, toast } from '@/state/ui';
import type { StudyLog, TimerSettings } from '@/types';
import { sessionTimeLabel, sortSessions } from './planUtils';

const PRESETS: { id: string; label: string; hint: string; values: Pick<TimerSettings, 'focusMin' | 'shortBreakMin' | 'longBreakMin'> }[] = [
  { id: '25', label: '25 / 5', hint: 'Pomodoro clásico', values: { focusMin: 25, shortBreakMin: 5, longBreakMin: 15 } },
  { id: '50', label: '50 / 10', hint: 'Bloques largos', values: { focusMin: 50, shortBreakMin: 10, longBreakMin: 30 } },
];

const SOURCE_LABEL: Record<StudyLog['source'], string> = { timer: 'Temporizador', manual: 'A mano', session: 'Sesión del plan' };

function setTimerSettings(patch: Partial<TimerSettings>): void {
  updateSettings((s) => ({ ...s, timer: { ...s.timer, ...patch } }));
  // Con el temporizador parado, la fase en pantalla adopta la nueva duración.
  const t = useTimer.getState();
  if (t.status === 'idle') setTimerPhase(t.phase);
}

export function TimerTab() {
  const timer = useTimer();
  const remaining = useTimerRemaining();
  const settings = useData((s) => s.settings.timer);
  const sessions = useData((s) => s.sessions);
  const logs = useData((s) => s.logs);
  const subjects = useSubjectMap();
  const today = todayISO();
  const [showSettings, setShowSettings] = useState(false);
  const [permission, setPermission] = useState<PermissionState>(() => notificationPermission());

  const subject = timer.subjectId ? subjects.get(timer.subjectId) : undefined;
  const topic = subject?.topics.find((t) => t.id === timer.topicId);
  const linked = timer.sessionId ? sessions.find((s) => s.id === timer.sessionId) : undefined;
  const todaySessions = useMemo(
    () => sortSessions(sessions.filter((s) => s.date === today && s.status !== 'done')),
    [sessions, today],
  );

  const focus = timer.phase === 'focus';
  const idle = timer.status === 'idle';
  const running = timer.status === 'running';
  const progress = timer.durationMs > 0 ? 1 - remaining / timer.durationMs : 0;
  const ringColor = focus ? (subject?.color ?? 'var(--accent)') : 'var(--ok)';
  const activePreset = PRESETS.find(
    (p) => p.values.focusMin === settings.focusMin && p.values.shortBreakMin === settings.shortBreakMin && p.values.longBreakMin === settings.longBreakMin,
  );
  const cycleLen = Math.max(1, settings.longEvery);
  const cyclePos = timer.focusCount % cycleLen;

  const todayLogs = logs.filter((l) => l.date === today);
  const studiedToday = todayLogs.reduce((t, l) => t + l.minutes, 0);
  const blocksToday = todayLogs.filter((l) => l.source === 'timer').length;
  const weekAgo = addDaysISO(today, -6);
  const recent = useMemo(
    () => logs.filter((l) => l.date >= weekAgo && l.date <= today).sort((a, b) => b.date.localeCompare(a.date) || b.startedAt - a.startedAt),
    [logs, weekAgo, today],
  );
  const recentByDate = useMemo(() => {
    const map = new Map<string, StudyLog[]>();
    for (const l of recent) {
      const list = map.get(l.date);
      if (list) list.push(l);
      else map.set(l.date, [l]);
    }
    return [...map.entries()];
  }, [recent]);

  const choosePhase = (phase: TimerPhase) => {
    if (phase === timer.phase && idle) return;
    setTimerPhase(phase);
  };
  const askPermission = async () => {
    const result = await requestNotificationPermission();
    setPermission(result);
    if (result === 'granted') toast('Te avisaremos cuando termine cada bloque.', { type: 'success' });
    else if (result === 'denied') toast('Has bloqueado los avisos. Puedes activarlos en los ajustes del navegador.', { type: 'warning' });
  };
  const removeLog = (log: StudyLog) => {
    deleteLog(log.id);
    toast(`Registro de ${fmtDuration(log.minutes)} eliminado.`, { action: { label: 'Deshacer', onClick: () => void addLog(log) } });
  };

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)] lg:items-start">
      <div className="min-w-0 space-y-5">
        {/* Reloj */}
        <Card className="flex flex-col items-center">
          <Segmented
            ariaLabel="Fase del temporizador"
            value={timer.phase}
            onChange={choosePhase}
            options={[
              { value: 'focus', label: <Responsive short="Estudio" long="Concentración" />, title: 'Concentración' },
              { value: 'short', label: <Responsive short="Desc. corto" long="Descanso corto" />, title: 'Descanso corto' },
              { value: 'long', label: <Responsive short="Desc. largo" long="Descanso largo" />, title: 'Descanso largo' },
            ]}
          />

          <div className="my-6">
            <ProgressRing value={progress} size={264} stroke={12} color={ringColor} label={`Quedan ${formatClock(remaining)}`}>
              <span className="text-xs font-medium uppercase tracking-wide text-faint">
                {PHASE_LABEL[timer.phase]}
                {timer.status === 'paused' && ' · en pausa'}
              </span>
              <span className="tabular mt-1 text-[56px] font-bold leading-none tracking-tight text-ink" aria-live="off">
                {formatClock(remaining)}
              </span>
              <span className="mt-2 max-w-[11rem] truncate text-[13px] text-muted">
                {focus ? (topic?.name ?? subject?.name ?? 'Estudio libre') : 'Levántate y estira un poco'}
              </span>
            </ProgressRing>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2.5">
            {running ? (
              <Button variant="primary" size="lg" className="min-w-36" icon={<Pause className="size-5" />} onClick={pauseTimer}>
                Pausar
              </Button>
            ) : (
              <Button variant="primary" size="lg" className="min-w-36" icon={<Play className="size-5" />} onClick={startTimer}>
                {idle ? 'Empezar' : 'Reanudar'}
              </Button>
            )}
            {!idle && (
              <Button size="lg" icon={<Square className="size-4" />} onClick={stopTimer}>
                Detener
              </Button>
            )}
            <Button size="lg" variant="ghost" icon={<SkipForward className="size-4" />} onClick={skipTimerPhase}>
              Saltar
            </Button>
          </div>

          <div className="mt-5 flex items-center gap-2 text-xs text-muted" aria-label={`Bloque ${cyclePos + 1} de ${cycleLen} antes del descanso largo`}>
            {Array.from({ length: cycleLen }, (_, i) => (
              <span key={i} className={cx('size-2.5 rounded-full', i < cyclePos ? 'bg-accent' : 'bg-surface-3')} aria-hidden />
            ))}
            <span className="ml-1">
              {cyclePos} de {cycleLen} bloques para el descanso largo
            </span>
          </div>
          {!idle && focus && (
            <p className="mt-2 text-center text-xs text-faint">Al detener o saltar se guarda el tiempo que lleves estudiado.</p>
          )}
        </Card>

        {/* Duraciones */}
        <Card>
          <CardTitle
            icon={<Settings2 />}
            action={
              <Button size="sm" variant="ghost" onClick={() => setShowSettings((v) => !v)} aria-expanded={showSettings}>
                {showSettings ? 'Ocultar' : 'Personalizar'}
              </Button>
            }
          >
            Duración de los bloques
          </CardTitle>
          <div className="flex flex-wrap gap-2">
            {PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                aria-pressed={activePreset?.id === p.id}
                onClick={() => setTimerSettings(p.values)}
                className={cx(
                  'min-h-12 flex-1 rounded-xl border px-3 py-2 text-left transition',
                  activePreset?.id === p.id ? 'border-accent bg-accent/8' : 'border-line hover:bg-surface-2',
                )}
              >
                <span className="tabular block text-sm font-semibold text-ink">{p.label}</span>
                <span className="block text-xs text-muted">{p.hint}</span>
              </button>
            ))}
            <button
              type="button"
              aria-pressed={!activePreset}
              onClick={() => setShowSettings(true)}
              className={cx(
                'min-h-12 flex-1 rounded-xl border px-3 py-2 text-left transition',
                !activePreset ? 'border-accent bg-accent/8' : 'border-line hover:bg-surface-2',
              )}
            >
              <span className="tabular block text-sm font-semibold text-ink">
                {activePreset ? 'A medida' : `${settings.focusMin} / ${settings.shortBreakMin}`}
              </span>
              <span className="block text-xs text-muted">Personalizado</span>
            </button>
          </div>
          {showSettings && (
            <div className="mt-4 space-y-4 border-t border-line pt-4">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <MinutesField label="Concentración" value={settings.focusMin} max={180} onChange={(focusMin) => setTimerSettings({ focusMin })} />
                <MinutesField label="Descanso corto" value={settings.shortBreakMin} max={60} onChange={(shortBreakMin) => setTimerSettings({ shortBreakMin })} />
                <MinutesField label="Descanso largo" value={settings.longBreakMin} max={120} onChange={(longBreakMin) => setTimerSettings({ longBreakMin })} />
                <Field label="Descanso largo cada">
                  <NumberInput
                    aria-label="Bloques antes del descanso largo"
                    value={settings.longEvery}
                    min={1}
                    max={12}
                    decimals={0}
                    suffix="bloq."
                    onChange={(n) => {
                      if (n !== null && n >= 1 && n <= 12) setTimerSettings({ longEvery: n });
                    }}
                  />
                </Field>
              </div>
              <Switch
                checked={settings.autoStartBreaks}
                onChange={(autoStartBreaks) => setTimerSettings({ autoStartBreaks })}
                label="Encadenar fases automáticamente"
                description="Al terminar un bloque empieza solo el descanso, y al terminar el descanso, el siguiente bloque."
              />
              <Switch
                checked={settings.sound}
                onChange={(sound) => setTimerSettings({ sound })}
                label="Sonido al terminar"
                description="Un aviso sonoro suave cuando acaba cada fase (con la app abierta)."
              />
            </div>
          )}
        </Card>

        {permission === 'default' && (
          <Banner
            tone="info"
            title="Avisos al terminar cada bloque"
            action={
              <Button size="sm" variant="soft" icon={<BellRing className="size-3.5" />} onClick={() => void askPermission()}>
                Permitir avisos
              </Button>
            }
          >
            Con las notificaciones activadas te avisamos aunque estés en otra pestaña o con la app en segundo plano.
          </Banner>
        )}
        {permission === 'denied' && (
          <p className="px-1 text-xs text-faint">
            Las notificaciones están bloqueadas en este navegador: el aviso de fin de bloque solo se verá con la app abierta.
          </p>
        )}
        {permission === 'unsupported' && isIOS() && !isStandalone() && (
          <p className="px-1 text-xs text-faint">
            En iPhone y iPad, instala Aula en la pantalla de inicio (Compartir → «Añadir a pantalla de inicio») para recibir avisos al terminar cada bloque.
          </p>
        )}
      </div>

      <div className="min-w-0 space-y-5">
        {/* Qué se estudia */}
        <Card>
          <CardTitle>¿Qué vas a estudiar?</CardTitle>
          <div className="space-y-3">
            <Field label="Asignatura" htmlFor="timer-subject">
              <SubjectSelect
                id="timer-subject"
                value={timer.subjectId}
                noneLabel="Estudio libre (sin asignatura)"
                onChange={(subjectId) => setTimerTarget({ subjectId, topicId: null, sessionId: null })}
              />
            </Field>
            {subject && subject.topics.length > 0 && (
              <Field label="Tema" htmlFor="timer-topic">
                <Select
                  id="timer-topic"
                  value={timer.topicId ?? ''}
                  onChange={(e) => setTimerTarget({ topicId: e.target.value || null, sessionId: null })}
                >
                  <option value="">Sin tema concreto</option>
                  {subject.topics.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name || 'Tema sin nombre'}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
          </div>

          {todaySessions.length > 0 && (
            <div className="mt-4 border-t border-line pt-3">
              <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-faint">O elige una sesión de hoy</p>
              <ul className="space-y-1.5">
                {todaySessions.map((s) => {
                  const active = timer.sessionId === s.id;
                  const sub = s.subjectId ? subjects.get(s.subjectId) : undefined;
                  return (
                    <li key={s.id}>
                      <button
                        type="button"
                        aria-pressed={active}
                        onClick={() =>
                          active
                            ? setTimerTarget({ sessionId: null })
                            : setTimerTarget({ sessionId: s.id, subjectId: s.subjectId, topicId: s.topicId })
                        }
                        className={cx(
                          'flex min-h-12 w-full items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition',
                          active ? 'border-accent bg-accent/8' : 'border-line hover:bg-surface-2',
                        )}
                      >
                        <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: sub?.color ?? 'var(--border-strong)' }} aria-hidden />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[13px] font-medium text-ink">{s.title || sub?.name || 'Sesión de estudio'}</span>
                          <span className="tabular block text-xs text-muted">
                            {sessionTimeLabel(s) ? `${sessionTimeLabel(s)} · ` : ''}
                            {s.doneMin > 0 ? `${fmtDuration(s.doneMin)} de ${fmtDuration(s.durationMin)}` : fmtDuration(s.durationMin)}
                          </span>
                        </span>
                        {active && <Badge tone="accent">Elegida</Badge>}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {linked && linked.status !== 'done' && idle && focus && (
            <button
              type="button"
              onClick={() => setTimerMinutes(Math.max(1, linked.durationMin - linked.doneMin))}
              className="mt-3 text-[13px] font-semibold text-accent hover:underline"
            >
              Usar lo que queda de la sesión ({fmtDuration(Math.max(1, linked.durationMin - linked.doneMin))}) como duración
            </button>
          )}
          <p className="mt-3 text-xs text-faint">
            El tiempo de cada bloque de concentración se guarda solo en tus estadísticas
            {linked ? ' y cuenta como progreso de la sesión elegida.' : '.'}
          </p>
        </Card>

        {/* Hoy */}
        <Card>
          <CardTitle
            action={
              <Button size="sm" variant="soft" icon={<Plus className="size-3.5" />} onClick={() => openEditor({ kind: 'log' })}>
                Añadir tiempo a mano
              </Button>
            }
          >
            Tiempo estudiado
          </CardTitle>
          <dl className="grid grid-cols-2 gap-2 text-center">
            <div className="rounded-xl bg-surface-2 px-2 py-3">
              <dt className="text-[11px] uppercase tracking-wide text-faint">Hoy has estudiado</dt>
              <dd className="tabular mt-0.5 text-lg font-bold text-ink">{fmtDuration(studiedToday)}</dd>
            </div>
            <div className="rounded-xl bg-surface-2 px-2 py-3">
              <dt className="text-[11px] uppercase tracking-wide text-faint">Bloques hoy</dt>
              <dd className="tabular mt-0.5 text-lg font-bold text-ink">{blocksToday}</dd>
            </div>
          </dl>

          {recentByDate.length === 0 ? (
            <p className="mt-4 text-center text-[13px] text-muted">Aún no hay tiempo registrado esta semana. Empieza un bloque o añádelo a mano.</p>
          ) : (
            <div className="mt-4 space-y-3">
              {recentByDate.map(([date, list]) => (
                <section key={date}>
                  <h4 className="flex items-baseline justify-between text-xs font-semibold uppercase tracking-wide text-faint">
                    <span>{capitalize(friendlyDate(date, today))}</span>
                    <span className="tabular normal-case">{fmtDuration(list.reduce((t, l) => t + l.minutes, 0))}</span>
                  </h4>
                  <ul className="mt-1 divide-y divide-line">
                    {list.map((log) => {
                      const sub = log.subjectId ? subjects.get(log.subjectId) : undefined;
                      const top = sub?.topics.find((t) => t.id === log.topicId);
                      const fromSession = log.source === 'session';
                      return (
                        <li key={log.id} className="flex min-h-11 items-center gap-2.5 py-1">
                          <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: sub?.color ?? 'var(--border-strong)' }} aria-hidden />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[13px] text-ink">{top?.name ?? sub?.name ?? 'Estudio libre'}</span>
                            <span className="tabular block truncate text-xs text-muted">
                              {fmtDate(new Date(log.startedAt), 'HH:mm')} · {SOURCE_LABEL[log.source]}
                              {top && sub ? ` · ${sub.name}` : ''}
                            </span>
                          </span>
                          <span className="tabular shrink-0 text-[13px] font-semibold text-ink">{fmtDuration(log.minutes)}</span>
                          {fromSession ? (
                            <IconButton
                              label="Ver la sesión del plan"
                              size="sm"
                              disabled={!log.sessionId || !sessions.some((s) => s.id === log.sessionId)}
                              onClick={() => log.sessionId && openEditor({ kind: 'session', id: log.sessionId })}
                            >
                              <Pencil className="size-3.5" />
                            </IconButton>
                          ) : (
                            <>
                              <IconButton label="Editar registro" size="sm" onClick={() => openEditor({ kind: 'log', defaults: log })}>
                                <Pencil className="size-3.5" />
                              </IconButton>
                              <IconButton label="Eliminar registro" size="sm" onClick={() => removeLog(log)}>
                                <Trash2 className="size-3.5" />
                              </IconButton>
                            </>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}
              <p className="text-xs text-faint">
                Últimos 7 días · {pluralize(recent.length, 'registro', 'registros')}. El historial completo está en Estadísticas.
              </p>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}

/** Texto abreviado en móvil y completo a partir de `sm`. */
function Responsive({ short, long }: { short: string; long: string }) {
  return (
    <>
      <span className="sm:hidden">{short}</span>
      <span className="hidden sm:inline">{long}</span>
    </>
  );
}

function MinutesField({ label, value, max, onChange }: { label: string; value: number; max: number; onChange: (minutes: number) => void }) {
  return (
    <Field label={label}>
      <NumberInput
        aria-label={`${label} (minutos)`}
        value={value}
        min={1}
        max={max}
        decimals={0}
        suffix="min"
        onChange={(n) => {
          if (n !== null && n >= 1 && n <= max) onChange(n);
        }}
      />
    </Field>
  );
}
