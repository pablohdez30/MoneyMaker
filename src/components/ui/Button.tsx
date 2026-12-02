import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { cx } from './cx';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'soft';
type Size = 'sm' | 'md' | 'lg';

const VARIANT: Record<Variant, string> = {
  primary: 'bg-accent text-accent-fg hover:brightness-110 active:brightness-95 shadow-card',
  secondary: 'bg-surface text-ink border border-line hover:bg-surface-2 active:bg-surface-3 shadow-card',
  soft: 'bg-accent/10 text-accent hover:bg-accent/15 active:bg-accent/20',
  ghost: 'text-muted hover:bg-surface-2 hover:text-ink active:bg-surface-3',
  danger: 'bg-danger/10 text-danger hover:bg-danger/15 active:bg-danger/20',
};

const SIZE: Record<Size, string> = {
  sm: 'h-8 px-2.5 text-[13px] gap-1.5 rounded-lg',
  md: 'h-10 px-3.5 text-sm gap-2 rounded-xl',
  lg: 'h-12 px-5 text-[15px] gap-2 rounded-xl',
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  icon?: ReactNode;
  block?: boolean;
}

export function Button({ variant = 'secondary', size = 'md', icon, block, className, children, type, ...rest }: ButtonProps) {
  return (
    <button
      type={type ?? 'button'}
      className={cx(
        'inline-flex shrink-0 select-none items-center justify-center whitespace-nowrap font-medium transition duration-150',
        'disabled:pointer-events-none disabled:opacity-50',
        VARIANT[variant],
        SIZE[size],
        block && 'w-full',
        className,
      )}
      {...rest}
    >
      {icon}
      {children}
    </button>
  );
}

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** Texto accesible (obligatorio: el botón solo muestra un icono). */
  label: string;
  size?: 'sm' | 'md';
  variant?: 'ghost' | 'secondary' | 'soft' | 'danger';
  active?: boolean;
}

export function IconButton({ label, size = 'md', variant = 'ghost', active, className, children, type, ...rest }: IconButtonProps) {
  return (
    <button
      type={type ?? 'button'}
      aria-label={label}
      title={label}
      className={cx(
        'inline-flex shrink-0 items-center justify-center rounded-lg transition duration-150 disabled:pointer-events-none disabled:opacity-40',
        size === 'sm' ? 'size-8' : 'size-10',
        VARIANT[variant],
        active && 'bg-accent/10 text-accent',
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}
