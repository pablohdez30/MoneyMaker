import { useNavigate } from 'react-router-dom';
import { Cloud, CloudOff, RefreshCw, TriangleAlert } from 'lucide-react';
import { useSync } from '@/sync/engine';
import { cx } from '@/components/ui/cx';

/** Indicador del estado de la sincronización (lleva a Ajustes › Sincronización). */
export function SyncBadge({ expanded }: { expanded?: boolean }) {
  const status = useSync((s) => s.status);
  const pending = useSync((s) => s.pending);
  const navigate = useNavigate();

  const info = {
    off: { icon: <CloudOff className="size-4" />, text: 'Solo en este dispositivo', tone: 'text-faint' },
    idle: {
      icon: <Cloud className="size-4" />,
      text: pending > 0 ? `${pending} cambios por subir` : 'Sincronizado',
      tone: 'text-ok',
    },
    syncing: { icon: <RefreshCw className="size-4 animate-spin" />, text: 'Sincronizando…', tone: 'text-accent' },
    offline: { icon: <CloudOff className="size-4" />, text: 'Sin conexión', tone: 'text-warn' },
    error: { icon: <TriangleAlert className="size-4" />, text: 'Error al sincronizar', tone: 'text-danger' },
  }[status];

  return (
    <button
      type="button"
      title={info.text}
      onClick={() => navigate('/ajustes?seccion=sincronizacion')}
      className={cx(
        'flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-xs font-medium transition hover:bg-surface-2',
        expanded ? 'justify-start bg-surface-2' : 'justify-center lg:justify-start',
        info.tone,
      )}
    >
      {info.icon}
      <span className={cx('truncate', !expanded && 'hidden lg:inline')}>{info.text}</span>
    </button>
  );
}
