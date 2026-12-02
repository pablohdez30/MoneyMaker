/**
 * Capa mínima sobre la API de notificaciones del navegador.
 *
 * En móviles (iOS y Android) las notificaciones solo pueden mostrarse a través
 * del service worker (`registration.showNotification`); en iPhone y iPad,
 * además, la app tiene que estar instalada en la pantalla de inicio
 * (iOS/iPadOS 16.4 o posterior).
 */

export type PermissionState = 'granted' | 'denied' | 'default' | 'unsupported';

export function isIOS(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  // iPadOS se identifica como Mac, pero con pantalla táctil.
  return /iPad|iPhone|iPod/.test(ua) || (ua.includes('Macintosh') && navigator.maxTouchPoints > 1);
}

export function isAndroid(): boolean {
  return typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);
}

/** ¿La app se está ejecutando instalada (pantalla de inicio) y no en una pestaña? */
export function isStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = navigator as Navigator & { standalone?: boolean };
  return nav.standalone === true || matchMedia('(display-mode: standalone)').matches;
}

export function notificationsSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function notificationPermission(): PermissionState {
  if (!notificationsSupported()) return 'unsupported';
  return Notification.permission;
}

export async function requestNotificationPermission(): Promise<PermissionState> {
  if (!notificationsSupported()) return 'unsupported';
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

export interface NotifyOptions {
  body?: string;
  /** Las notificaciones con la misma etiqueta se sustituyen entre sí. */
  tag?: string;
  /** Ruta interna que se abre al tocar la notificación (p. ej. `#/tareas`). */
  url?: string;
}

/** Muestra una notificación del sistema. Devuelve false si no ha sido posible. */
export async function showSystemNotification(title: string, opts: NotifyOptions = {}): Promise<boolean> {
  if (notificationPermission() !== 'granted') return false;
  const options: NotificationOptions = {
    body: opts.body,
    tag: opts.tag,
    icon: 'pwa-192.png',
    badge: 'badge-96.png',
    data: { url: opts.url ?? '#/' },
  };
  try {
    const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : undefined;
    if (reg) {
      await reg.showNotification(title, options);
      return true;
    }
  } catch {
    /* probamos la vía clásica */
  }
  try {
    const n = new Notification(title, options);
    n.onclick = () => {
      window.focus();
      if (opts.url) location.hash = opts.url.replace(/^#/, '');
      n.close();
    };
    return true;
  } catch {
    return false;
  }
}

/** Pitido suave generado por código (no necesita archivos de audio). */
export function playChime(): void {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const now = ctx.currentTime;
    [660, 880, 1100].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const t = now + i * 0.16;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.18, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.5);
    });
    setTimeout(() => void ctx.close().catch(() => undefined), 1500);
  } catch {
    /* sin audio */
  }
}
