import { useEffect } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { RefreshCw } from 'lucide-react';
import { flushWrites } from '@/state/store';
import { toast } from '@/state/ui';
import { Button } from '@/components/ui/Button';

/**
 * Registra el service worker (uso sin conexión) y avisa cuando hay una versión
 * nueva. La actualización solo se aplica cuando el usuario lo pide y después
 * de escribir en disco cualquier cambio pendiente: no se pierde nada.
 */
export function UpdatePrompt() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    offlineReady: [offlineReady, setOfflineReady],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, registration) {
      if (!registration) return;
      // Busca versiones nuevas cada hora y al volver a la app.
      const check = () => void registration.update().catch(() => undefined);
      setInterval(check, 60 * 60 * 1000);
      document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && check());
    },
    onRegisterError(error) {
      console.warn('[pwa] No se pudo registrar el service worker', error);
    },
  });

  useEffect(() => {
    if (!offlineReady) return;
    toast('Lista para usarse sin conexión.', { type: 'success' });
    setOfflineReady(false);
  }, [offlineReady, setOfflineReady]);

  if (!needRefresh) return null;
  return (
    <div
      className="fixed inset-x-0 z-[75] flex justify-center px-4"
      style={{ bottom: 'calc(var(--safe-bottom) + 84px)' }}
      role="status"
    >
      <div className="flex w-full max-w-sm animate-toast-in items-center gap-3 rounded-2xl border border-line bg-surface p-3 shadow-modal">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent/10 text-accent">
          <RefreshCw className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-ink">Hay una versión nueva</p>
          <p className="text-xs text-muted">Tus datos se conservan al actualizar.</p>
        </div>
        <Button variant="ghost" size="sm" onClick={() => setNeedRefresh(false)}>
          Luego
        </Button>
        <Button
          variant="primary"
          size="sm"
          onClick={() => {
            void flushWrites().then(() => updateServiceWorker(true));
          }}
        >
          Actualizar
        </Button>
      </div>
    </div>
  );
}
