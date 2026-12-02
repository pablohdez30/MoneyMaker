import type { HTMLAttributes, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { CircleAlert, CircleCheck, Info, TriangleAlert, X } from 'lucide-react';
import { dismissToast, useUI } from '@/state/ui';
import { cx } from './cx';

/* ───────────── Tarjeta ───────────── */

export function Card({
  className,
  children,
  padded = true,
  ...rest
}: HTMLAttributes<HTMLDivElement> & { padded?: boolean }) {
  return (
    <div className={cx('rounded-2xl border border-line bg-surface shadow-card', padded && 'p-4 sm:p-5', className)} {...rest}>
      {children}
    </div>
  );
}

export function CardTitle({ children, action, icon }: { children: ReactNode; action?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="mb-3 flex items-center gap-2">
      {icon && <span className="text-muted [&>svg]:size-4">{icon}</span>}
      <h3 className="min-w-0 flex-1 truncate text-sm font-semibold text-ink">{children}</h3>
      {action}
    </div>
  );
}

/* ───────────── Etiquetas ───────────── */

export function Badge({
  children,
  color,
  tone = 'neutral',
  className,
  title,
}: {
  children: ReactNode;
  /** Color propio (hex). Tiene prioridad sobre `tone`. */
  color?: string;
  tone?: 'neutral' | 'accent' | 'danger' | 'warn' | 'ok';
  className?: string;
  title?: string;
}) {
  const tones = {
    neutral: 'bg-surface-2 text-muted',
    accent: 'bg-accent/10 text-accent',
    danger: 'bg-danger/10 text-danger',
    warn: 'bg-warn/15 text-warn',
    ok: 'bg-ok/12 text-ok',
  };
  return (
    <span
      title={title}
      className={cx(
        'inline-flex max-w-full items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11px] font-medium leading-4',
        !color && tones[tone],
        className,
      )}
      style={color ? { backgroundColor: `color-mix(in srgb, ${color} 14%, transparent)`, color } : undefined}
    >
      {children}
    </span>
  );
}

/* ───────────── Progreso ───────────── */

export function ProgressBar({
  value,
  color,
  className,
  height = 6,
  label,
}: {
  /** De 0 a 1. */
  value: number;
  color?: string;
  className?: string;
  height?: number;
  label?: string;
}) {
  const pct = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0)) * 100;
  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(pct)}
      aria-label={label}
      className={cx('w-full overflow-hidden rounded-full bg-surface-3', className)}
      style={{ height }}
    >
      <div
        className="h-full rounded-full transition-[width] duration-500 ease-out"
        style={{ width: `${pct}%`, backgroundColor: color ?? 'var(--accent)' }}
      />
    </div>
  );
}

export function ProgressRing({
  value,
  size = 72,
  stroke = 7,
  color,
  children,
  label,
}: {
  /** De 0 a 1. */
  value: number;
  size?: number;
  stroke?: number;
  color?: string;
  children?: ReactNode;
  label?: string;
}) {
  const v = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <div
      className="relative inline-flex shrink-0 items-center justify-center"
      style={{ width: size, height: size }}
      role="img"
      aria-label={label ?? `${Math.round(v * 100)} %`}
    >
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--surface-3)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color ?? 'var(--accent)'}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - v)}
          style={{ transition: 'stroke-dashoffset 0.6s ease-out' }}
        />
      </svg>
      {children !== undefined && (
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">{children}</div>
      )}
    </div>
  );
}

/* ───────────── Estados vacíos y avisos ───────────── */

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon?: ReactNode;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cx('flex flex-col items-center justify-center px-6 py-10 text-center', className)}>
      {icon && (
        <div className="mb-3 flex size-12 items-center justify-center rounded-2xl bg-surface-2 text-muted [&>svg]:size-6">
          {icon}
        </div>
      )}
      <p className="text-sm font-semibold text-ink">{title}</p>
      {description && <p className="mt-1 max-w-sm text-[13px] text-muted">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

const BANNER = {
  info: { cls: 'border-accent/25 bg-accent/8 text-ink', icon: <Info className="text-accent" /> },
  warn: { cls: 'border-warn/30 bg-warn/10 text-ink', icon: <TriangleAlert className="text-warn" /> },
  danger: { cls: 'border-danger/30 bg-danger/10 text-ink', icon: <CircleAlert className="text-danger" /> },
  ok: { cls: 'border-ok/30 bg-ok/10 text-ink', icon: <CircleCheck className="text-ok" /> },
};

export function Banner({
  tone = 'info',
  title,
  children,
  action,
  className,
}: {
  tone?: keyof typeof BANNER;
  title?: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  const b = BANNER[tone];
  return (
    <div className={cx('flex items-start gap-3 rounded-xl border px-3.5 py-3 text-[13px]', b.cls, className)} role="status">
      <span className="mt-0.5 shrink-0 [&>svg]:size-4">{b.icon}</span>
      <div className="min-w-0 flex-1">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className={cx('text-muted', !!title && 'mt-0.5')}>{children}</div>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

/* ───────────── Avisos emergentes ───────────── */

const TOAST_ICON = {
  info: <Info className="size-4 text-accent" />,
  success: <CircleCheck className="size-4 text-ok" />,
  error: <CircleAlert className="size-4 text-danger" />,
  warning: <TriangleAlert className="size-4 text-warn" />,
};

export function ToastHost() {
  const toasts = useUI((s) => s.toasts);
  if (toasts.length === 0) return null;
  return createPortal(
    <div
      className="pointer-events-none fixed inset-x-0 z-[80] flex flex-col items-center gap-2 px-4"
      style={{ bottom: 'calc(var(--safe-bottom) + 84px)' }}
      aria-live="polite"
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          className="pointer-events-auto flex w-full max-w-sm animate-toast-in items-center gap-2.5 rounded-xl border border-line bg-surface px-3.5 py-2.5 text-[13px] text-ink shadow-pop"
        >
          <span className="shrink-0">{TOAST_ICON[t.type]}</span>
          <span className="min-w-0 flex-1">{t.message}</span>
          {t.action && (
            <button
              type="button"
              className="shrink-0 rounded-md px-2 py-1 text-xs font-semibold text-accent hover:bg-accent/10"
              onClick={() => {
                t.action?.onClick();
                dismissToast(t.id);
              }}
            >
              {t.action.label}
            </button>
          )}
          <button
            type="button"
            aria-label="Cerrar aviso"
            className="shrink-0 rounded-md p-1 text-faint hover:text-ink"
            onClick={() => dismissToast(t.id)}
          >
            <X className="size-3.5" />
          </button>
        </div>
      ))}
    </div>,
    document.body,
  );
}

export function Spinner({ className }: { className?: string }) {
  return (
    <span
      className={cx('inline-block size-4 animate-spin rounded-full border-2 border-current border-t-transparent', className)}
      role="status"
      aria-label="Cargando"
    />
  );
}
