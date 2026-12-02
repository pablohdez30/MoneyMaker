import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, BellRing, Timer } from 'lucide-react';
import { capitalize, fmtDate, toISO, todayISO } from '@/lib/dates';
import { clearInbox, markInboxRead, useInbox, type InboxItem } from '@/state/inbox';
import { formatClock, useTimer, useTimerRemaining } from '@/state/timer';
import { setInboxOpen, useUI } from '@/state/ui';
import { Button, IconButton } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/Feedback';
import { Modal } from '@/components/ui/Overlay';
import { cx } from '@/components/ui/cx';

function whenLabel(at: number): string {
  const d = new Date(at);
  const day = toISO(d);
  const time = fmtDate(d, 'HH:mm');
  if (day === todayISO()) return `Hoy, ${time}`;
  return `${capitalize(fmtDate(d, 'EEE d MMM'))}, ${time}`;
}

function TimerChip() {
  const status = useTimer((s) => s.status);
  const phase = useTimer((s) => s.phase);
  const remaining = useTimerRemaining();
  const navigate = useNavigate();
  if (status === 'idle') {
    return (
      <IconButton label="Temporizador de estudio" onClick={() => navigate('/planificador?tab=temporizador')}>
        <Timer className="size-5" />
      </IconButton>
    );
  }
  return (
    <button
      type="button"
      onClick={() => navigate('/planificador?tab=temporizador')}
      aria-label={`Temporizador: quedan ${formatClock(remaining)}`}
      className={cx(
        'tabular inline-flex h-10 items-center gap-1.5 rounded-xl px-2.5 text-sm font-semibold transition',
        phase === 'focus' ? 'bg-accent/10 text-accent' : 'bg-ok/12 text-ok',
        status === 'paused' && 'opacity-70',
      )}
    >
      <Timer className="size-4" />
      {formatClock(remaining)}
    </button>
  );
}

function InboxRow({ item, onOpen }: { item: InboxItem; onOpen: () => void }) {
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className="flex w-full items-start gap-3 rounded-xl px-2 py-2.5 text-left transition hover:bg-surface-2"
      >
        <span
          className={cx('mt-1.5 size-2 shrink-0 rounded-full', item.read ? 'bg-transparent' : 'bg-accent')}
          aria-hidden
        />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium text-ink">{item.title}</span>
          {item.body && <span className="mt-0.5 block text-[13px] text-muted">{item.body}</span>}
          <span className="mt-1 block text-[11px] text-faint">
            {whenLabel(item.at)}
            {item.missed && ' · sonó con la app cerrada'}
          </span>
        </span>
      </button>
    </li>
  );
}

/** Campana de avisos y acceso al temporizador, presentes en todas las pantallas. */
export function GlobalActions() {
  const items = useInbox((s) => s.items);
  const open = useUI((s) => s.inboxOpen);
  const navigate = useNavigate();
  const unread = items.filter((i) => !i.read).length;

  useEffect(() => {
    if (!open) return;
    // Se marcan como leídos al cerrar, para que el punto azul se vea mientras está abierto.
    return () => markInboxRead();
  }, [open]);

  return (
    <>
      <TimerChip />
      <IconButton
        label={unread > 0 ? `Avisos (${unread} sin leer)` : 'Avisos'}
        onClick={() => setInboxOpen(true)}
        className="relative"
      >
        {unread > 0 ? <BellRing className="size-5" /> : <Bell className="size-5" />}
        {unread > 0 && (
          <span className="absolute right-1 top-1 flex min-w-4 items-center justify-center rounded-full bg-danger px-1 text-[10px] font-bold leading-4 text-white">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </IconButton>
      <Modal
        open={open}
        onClose={() => setInboxOpen(false)}
        title="Avisos"
        subtitle="Recordatorios recientes de exámenes, tareas y sesiones"
        footer={
          <>
            <Button
              variant="ghost"
              onClick={() => {
                setInboxOpen(false);
                navigate('/ajustes?seccion=notificaciones');
              }}
            >
              Configurar avisos
            </Button>
            {items.length > 0 && (
              <Button variant="secondary" onClick={clearInbox}>
                Vaciar
              </Button>
            )}
          </>
        }
      >
        {items.length === 0 ? (
          <EmptyState
            icon={<Bell />}
            title="No hay avisos"
            description="Aquí aparecerán los recordatorios de tus exámenes, tareas y sesiones de estudio."
          />
        ) : (
          <ul className="-mx-2 space-y-0.5">
            {items.map((item) => (
              <InboxRow
                key={item.key}
                item={item}
                onOpen={() => {
                  setInboxOpen(false);
                  navigate(item.url.replace(/^#/, '') || '/');
                }}
              />
            ))}
          </ul>
        )}
      </Modal>
    </>
  );
}
