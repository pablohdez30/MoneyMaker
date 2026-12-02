import { useEffect, useState, type ReactNode } from 'react';
import { Card, Input, cx } from '@/components/ui';

/** Bloque de ajustes con título y descripción. */
export function Section({
  title,
  description,
  children,
  action,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <Card className={cx('mb-4', className)}>
      <div className="mb-4 flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-[15px] font-semibold text-ink">{title}</h2>
          {description && <p className="mt-1 text-[13px] leading-relaxed text-muted">{description}</p>}
        </div>
        {action}
      </div>
      {children}
    </Card>
  );
}

/** Fila «etiqueta a la izquierda, control a la derecha» (se apila en móvil si el control es ancho). */
export function Row({
  label,
  description,
  children,
  stack,
}: {
  label: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  /** Coloca el control debajo de la etiqueta en pantallas estrechas. */
  stack?: boolean;
}) {
  return (
    <div
      className={cx(
        'flex gap-3 border-t border-line py-3 first:border-t-0 first:pt-0 last:pb-0',
        stack ? 'flex-col sm:flex-row sm:items-center sm:justify-between' : 'items-center justify-between',
      )}
    >
      <div className="min-w-0 flex-1">
        <p className="text-sm text-ink">{label}</p>
        {description && <p className="mt-0.5 text-xs leading-relaxed text-muted">{description}</p>}
      </div>
      <div className={cx('shrink-0', stack && 'w-full sm:w-auto')}>{children}</div>
    </div>
  );
}

/** Campo de texto que guarda al salir (o al pulsar Intro), no en cada tecla. */
export function CommitInput({
  value,
  onCommit,
  required,
  ...rest
}: Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> & {
  value: string;
  onCommit: (value: string) => void;
  required?: boolean;
}) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const commit = () => {
    const next = text.trim();
    if (required && next === '') {
      setText(value);
      return;
    }
    if (next !== value) onCommit(next);
  };
  return (
    <Input
      {...rest}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
      }}
      className={cx('h-10', rest.className)}
    />
  );
}

/** Lista numerada de pasos. */
export function Steps({ items }: { items: ReactNode[] }) {
  return (
    <ol className="space-y-2.5">
      {items.map((item, i) => (
        <li key={i} className="flex gap-3 text-[13px] leading-relaxed text-ink">
          <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-accent/10 text-[11px] font-semibold text-accent">
            {i + 1}
          </span>
          <span className="min-w-0 flex-1">{item}</span>
        </li>
      ))}
    </ol>
  );
}
