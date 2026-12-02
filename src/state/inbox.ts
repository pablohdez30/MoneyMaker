/**
 * Entrega de recordatorios y bandeja de avisos.
 *
 * Mientras la app está abierta (o en segundo plano y el sistema la mantiene
 * viva) se comprueba cada pocos segundos qué avisos tocan y se muestran como
 * notificación del sistema. Los que sonaron con la app cerrada no se pierden:
 * al volver a abrirla aparecen en la bandeja (la campana) como pendientes.
 */
import { create } from 'zustand';
import { metaGet, metaSet } from '@/db/db';
import { showSystemNotification } from '@/lib/notify';
import { buildReminders, type DueReminder } from '@/lib/reminders';
import { getData } from './store';
import { setInboxOpen, toast } from './ui';

export interface InboxItem extends DueReminder {
  read: boolean;
  /** Sonó con la app cerrada. */
  missed: boolean;
}

interface InboxState {
  items: InboxItem[];
  loaded: boolean;
}

interface Persisted {
  items: InboxItem[];
  delivered: Record<string, number>;
  lastCheck: number;
}

const META_KEY = 'inbox';
const LOOKBACK = 48 * 3600_000;
/** Un aviso se considera «en hora» si se entrega dentro de este margen. */
const FRESH = 10 * 60_000;
const MAX_ITEMS = 60;

export const useInbox = create<InboxState>(() => ({ items: [], loaded: false }));

let delivered: Record<string, number> = {};
let lastCheck = 0;
let checking = false;

async function persist(): Promise<void> {
  const payload: Persisted = { items: useInbox.getState().items, delivered, lastCheck };
  try {
    await metaSet(META_KEY, payload);
  } catch {
    /* si falla, se reintenta en la siguiente comprobación */
  }
}

export async function loadInbox(): Promise<void> {
  try {
    const saved = await metaGet<Persisted>(META_KEY);
    if (saved) {
      delivered = saved.delivered ?? {};
      lastCheck = saved.lastCheck ?? 0;
      useInbox.setState({ items: saved.items ?? [], loaded: true });
      return;
    }
  } catch {
    /* empezamos de cero */
  }
  // Primer arranque: no avisamos de cosas anteriores a la instalación.
  lastCheck = Date.now();
  useInbox.setState({ loaded: true });
}

/** Comprueba qué recordatorios tocan y los entrega. */
export async function checkReminders(): Promise<void> {
  const data = getData();
  if (!data.ready || !useInbox.getState().loaded || checking) return;
  checking = true;
  try {
    const now = Date.now();
    const from = Math.max(now - LOOKBACK, lastCheck - 60_000);
    const due = buildReminders(data, from, now).filter((r) => !(r.key in delivered));
    lastCheck = now;
    if (due.length === 0) return;

    const systemOn = data.settings.notifications.enabled;
    const fresh = due.filter((r) => now - r.at <= FRESH);
    const missed = due.filter((r) => now - r.at > FRESH);
    for (const r of due) delivered[r.key] = r.at;

    const visible = typeof document !== 'undefined' && document.visibilityState === 'visible';
    for (const r of fresh) {
      if (systemOn) void showSystemNotification(r.title, { body: r.body, tag: r.key, url: r.url });
      if (visible) toast(r.title, { type: 'info', action: { label: 'Ver', onClick: () => setInboxOpen(true) } });
    }
    if (missed.length > 0 && visible) {
      toast(missed.length === 1 ? 'Tienes 1 aviso que sonó con la app cerrada.' : `Tienes ${missed.length} avisos que sonaron con la app cerrada.`, {
        type: 'warning',
        action: { label: 'Ver', onClick: () => setInboxOpen(true) },
      });
    }

    const items: InboxItem[] = [
      ...due.map((r) => ({ ...r, read: false, missed: now - r.at > FRESH })),
      ...useInbox.getState().items,
    ]
      .sort((a, b) => b.at - a.at)
      .slice(0, MAX_ITEMS);
    useInbox.setState({ items });

    // Limpieza de claves antiguas.
    const cutoff = now - 60 * 86_400_000;
    for (const [key, at] of Object.entries(delivered)) if (at < cutoff) delete delivered[key];
    await persist();
  } finally {
    checking = false;
  }
}

export function markInboxRead(): void {
  const items = useInbox.getState().items;
  if (!items.some((i) => !i.read)) return;
  useInbox.setState({ items: items.map((i) => ({ ...i, read: true })) });
  void persist();
}

export function clearInbox(): void {
  useInbox.setState({ items: [] });
  void persist();
}

/** Próximos avisos programados (para mostrarlos en Ajustes). */
export function upcomingReminders(days = 14): DueReminder[] {
  const now = Date.now();
  return buildReminders(getData(), now, now + days * 86_400_000);
}

let timer: ReturnType<typeof setInterval> | null = null;

/** Arranca la comprobación periódica. Devuelve la función para detenerla. */
export function startReminderLoop(): () => void {
  const run = () => void checkReminders();
  const onVisible = () => {
    if (document.visibilityState === 'visible') run();
  };
  if (timer) clearInterval(timer);
  timer = setInterval(run, 20_000);
  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('focus', run);
  run();
  return () => {
    if (timer) clearInterval(timer);
    timer = null;
    document.removeEventListener('visibilitychange', onVisible);
    window.removeEventListener('focus', run);
  };
}
