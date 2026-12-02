import { Component, lazy, useEffect, type ErrorInfo, type ReactNode } from 'react';
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { GraduationCap } from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import { UpdatePrompt } from '@/components/layout/UpdatePrompt';
import { Banner, Button, ConfirmHost, Spinner, ToastHost } from '@/components/ui';
import { EditorHost } from '@/features/editors/EditorHost';
import { loadInbox, startReminderLoop } from '@/state/inbox';
import { startAutoPlan } from '@/state/plan';
import { initStore, useData } from '@/state/store';
import { setTimerPhase, tickTimer, useTimer } from '@/state/timer';
import { initSync } from '@/sync/engine';

const HomePage = lazy(() => import('@/features/home/HomePage'));
const TasksPage = lazy(() => import('@/features/tasks/TasksPage'));
const CalendarPage = lazy(() => import('@/features/calendar/CalendarPage'));
const PlannerPage = lazy(() => import('@/features/planner/PlannerPage'));
const SubjectsPage = lazy(() => import('@/features/subjects/SubjectsPage'));
const SubjectDetailPage = lazy(() => import('@/features/subjects/SubjectDetailPage'));
const GradesPage = lazy(() => import('@/features/grades/GradesPage'));
const SubjectGradesPage = lazy(() => import('@/features/grades/SubjectGradesPage'));
const StatsPage = lazy(() => import('@/features/stats/StatsPage'));
const SettingsPage = lazy(() => import('@/features/settings/SettingsPage'));

/** Si una pantalla falla, se muestra un aviso en vez de una página en blanco. Los datos no se tocan. */
class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[app] Error de interfaz', error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-3 p-6 text-center">
        <h1 className="text-lg font-semibold text-ink">Algo ha fallado en esta pantalla</h1>
        <p className="text-sm text-muted">
          Tus datos están a salvo en el dispositivo. Vuelve al inicio o recarga la aplicación.
        </p>
        <p className="max-w-full truncate rounded-lg bg-surface-2 px-3 py-1.5 font-mono text-xs text-faint">
          {this.state.error.message}
        </p>
        <div className="mt-2 flex gap-2">
          <Button
            onClick={() => {
              location.hash = '#/';
              this.setState({ error: null });
            }}
          >
            Ir al inicio
          </Button>
          <Button variant="primary" onClick={() => location.reload()}>
            Recargar
          </Button>
        </div>
      </div>
    );
  }
}

function Splash() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-4 text-muted">
      <span className="flex size-14 items-center justify-center rounded-2xl bg-accent text-accent-fg">
        <GraduationCap className="size-7" />
      </span>
      <Spinner />
    </div>
  );
}

export default function App() {
  const ready = useData((s) => s.ready);
  const loadError = useData((s) => s.loadError);
  const saveError = useData((s) => s.saveError);

  useEffect(() => {
    let stopReminders: (() => void) | undefined;
    let stopAutoPlan: (() => void) | undefined;
    let cancelled = false;
    void (async () => {
      await initStore();
      if (cancelled) return;
      // La duración del temporizador sigue los ajustes guardados.
      if (useTimer.getState().status === 'idle') setTimerPhase(useTimer.getState().phase);
      await loadInbox();
      if (cancelled) return;
      stopReminders = startReminderLoop();
      stopAutoPlan = startAutoPlan();
      void initSync().catch((err) => console.error('[sync] No se pudo iniciar', err));
    })();
    const ticker = setInterval(tickTimer, 1000);
    const onVisible = () => document.visibilityState === 'visible' && tickTimer();
    document.addEventListener('visibilitychange', onVisible);
    // Al tocar una notificación, el service worker pide abrir una pantalla concreta.
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; url?: string } | null;
      if (data?.type === 'NAVIGATE' && typeof data.url === 'string') location.hash = data.url.replace(/^#/, '');
    };
    navigator.serviceWorker?.addEventListener('message', onMessage);
    return () => {
      cancelled = true;
      stopReminders?.();
      stopAutoPlan?.();
      clearInterval(ticker);
      document.removeEventListener('visibilitychange', onVisible);
      navigator.serviceWorker?.removeEventListener('message', onMessage);
    };
  }, []);

  if (!ready) return <Splash />;
  if (loadError) {
    return (
      <div className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-4 p-6 text-center">
        <h1 className="text-lg font-semibold">No se han podido cargar tus datos</h1>
        <p className="text-sm text-muted">{loadError}</p>
        <Button variant="primary" onClick={() => location.reload()}>
          Reintentar
        </Button>
      </div>
    );
  }

  return (
    <ErrorBoundary>
      <HashRouter>
        {saveError && (
          <div className="fixed inset-x-0 top-0 z-40 p-3 md:pl-24 lg:pl-64" style={{ paddingTop: 'calc(var(--safe-top) + 0.75rem)' }}>
            <Banner tone="danger" title="Cambios sin guardar">
              {saveError}
            </Banner>
          </div>
        )}
        <Routes>
          <Route element={<AppShell />}>
            <Route index element={<HomePage />} />
            <Route path="tareas" element={<TasksPage />} />
            <Route path="calendario" element={<CalendarPage />} />
            <Route path="planificador" element={<PlannerPage />} />
            <Route path="asignaturas" element={<SubjectsPage />} />
            <Route path="asignaturas/:id" element={<SubjectDetailPage />} />
            <Route path="notas" element={<GradesPage />} />
            <Route path="notas/:id" element={<SubjectGradesPage />} />
            <Route path="estadisticas" element={<StatsPage />} />
            <Route path="ajustes" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
        <EditorHost />
        <ConfirmHost />
        <ToastHost />
        <UpdatePrompt />
      </HashRouter>
    </ErrorBoundary>
  );
}
