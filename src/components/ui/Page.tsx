import type { ReactNode } from 'react';
import { GlobalActions } from '@/components/layout/GlobalActions';
import { cx } from './cx';

/**
 * Contenedor estándar de una pantalla: cabecera con título, acciones propias
 * de la página y acciones globales (avisos y temporizador).
 */
export function Page({
  title,
  subtitle,
  actions,
  toolbar,
  children,
  width = 'default',
  className,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  /** Botones de la página (p. ej. «Nueva tarea»). */
  actions?: ReactNode;
  /** Fila bajo el título: filtros, pestañas… */
  toolbar?: ReactNode;
  children: ReactNode;
  width?: 'default' | 'wide' | 'narrow';
  className?: string;
}) {
  const max = width === 'wide' ? 'max-w-[1400px]' : width === 'narrow' ? 'max-w-3xl' : 'max-w-6xl';
  return (
    <div className={cx('mx-auto w-full px-4 sm:px-6 lg:px-8', max)}>
      <header className="pb-4 pt-[calc(var(--safe-top)+1rem)] md:pt-7">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <h1 className="line-clamp-2 text-[26px] font-bold leading-tight tracking-tight text-ink md:text-[28px]">{title}</h1>
            {subtitle && <p className="mt-0.5 truncate text-sm text-muted">{subtitle}</p>}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {actions}
            <GlobalActions />
          </div>
        </div>
        {toolbar && <div className="mt-4">{toolbar}</div>}
      </header>
      <main className={cx('pb-[calc(var(--safe-bottom)+6.5rem)] md:pb-12', className)}>{children}</main>
    </div>
  );
}

/** Título de sección dentro de una página. */
export function SectionTitle({ children, action, className }: { children: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cx('mb-2 flex items-center justify-between gap-3', className)}>
      <h2 className="text-xs font-semibold uppercase tracking-wide text-faint">{children}</h2>
      {action}
    </div>
  );
}

export interface TabItem<T extends string> {
  id: T;
  label: ReactNode;
  icon?: ReactNode;
  badge?: ReactNode;
}

/** Pestañas subrayadas para secciones de una pantalla. */
export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
  className,
}: {
  tabs: TabItem<T>[];
  value: T;
  onChange: (id: T) => void;
  className?: string;
}) {
  return (
    <div role="tablist" className={cx('no-scrollbar flex gap-1 overflow-x-auto border-b border-line', className)}>
      {tabs.map((tab) => {
        const active = tab.id === value;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(tab.id)}
            className={cx(
              'relative -mb-px inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium transition',
              active ? 'border-accent text-ink' : 'border-transparent text-muted hover:text-ink',
            )}
          >
            {tab.icon && <span className="[&>svg]:size-4">{tab.icon}</span>}
            {tab.label}
            {tab.badge}
          </button>
        );
      })}
    </div>
  );
}
