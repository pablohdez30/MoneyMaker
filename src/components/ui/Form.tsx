import {
  useEffect,
  useId,
  useState,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { fmtNum, parseNum } from '@/lib/format';
import { cx } from './cx';

const CONTROL =
  'w-full rounded-xl border border-line bg-surface px-3 text-sm text-ink placeholder:text-faint transition ' +
  'focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20 disabled:opacity-60';

/* ───────────── Campo con etiqueta ───────────── */

export function Field({
  label,
  hint,
  error,
  children,
  className,
  htmlFor,
}: {
  label?: ReactNode;
  hint?: ReactNode;
  error?: string | null;
  children: ReactNode;
  className?: string;
  htmlFor?: string;
}) {
  return (
    <div className={cx('min-w-0', className)}>
      {label && (
        <label htmlFor={htmlFor} className="mb-1.5 block text-[13px] font-medium text-muted">
          {label}
        </label>
      )}
      {children}
      {error ? (
        <p role="alert" className="mt-1 text-xs text-danger">
          {error}
        </p>
      ) : hint ? (
        <p className="mt-1 text-xs text-faint">{hint}</p>
      ) : null}
    </div>
  );
}

/* ───────────── Controles básicos ───────────── */

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  invalid?: boolean;
}

export function Input({ className, invalid, ...rest }: InputProps) {
  return <input className={cx(CONTROL, 'h-10', invalid && 'border-danger', className)} {...rest} />;
}

export function Textarea({ className, rows = 3, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea rows={rows} className={cx(CONTROL, 'resize-y py-2 leading-relaxed', className)} {...rest} />;
}

export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <div className={cx('relative min-w-0', className)}>
      <select className={cx(CONTROL, 'h-10 appearance-none truncate pr-9')} {...rest}>
        {children}
      </select>
      <ChevronDown className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-faint" aria-hidden />
    </div>
  );
}

export function TimeField({
  value,
  onChange,
  className,
  ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'> & {
  value: string | null;
  onChange: (value: string | null) => void;
}) {
  return (
    <input
      type="time"
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value || null)}
      className={cx(CONTROL, 'h-10', className)}
      {...rest}
    />
  );
}

/**
 * Campo numérico que acepta coma o punto decimal («7,5» o «7.5»).
 * Devuelve `null` cuando está vacío.
 */
export function NumberInput({
  value,
  onChange,
  min,
  max,
  decimals = 2,
  suffix,
  className,
  invalid,
  ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type' | 'min' | 'max'> & {
  value: number | null;
  onChange: (value: number | null) => void;
  min?: number;
  max?: number;
  /** Nº máximo de decimales (0 = solo enteros). */
  decimals?: number;
  suffix?: ReactNode;
  invalid?: boolean;
}) {
  const format = (n: number | null) => (n === null ? '' : fmtNum(n, decimals, true));
  const [text, setText] = useState(format(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) setText(format(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, focused]);

  const parsed = text.trim() === '' ? null : parseNum(text);
  const bad =
    invalid ||
    (text.trim() !== '' && parsed === null) ||
    (parsed !== null && ((min !== undefined && parsed < min) || (max !== undefined && parsed > max)));

  return (
    <div className={cx('relative min-w-0', className)}>
      <input
        type="text"
        inputMode={decimals === 0 ? 'numeric' : 'decimal'}
        autoComplete="off"
        value={text}
        onFocus={() => setFocused(true)}
        onBlur={() => {
          setFocused(false);
          setText(format(value));
        }}
        onChange={(e) => {
          const next = e.target.value;
          setText(next);
          if (next.trim() === '') {
            onChange(null);
            return;
          }
          let n = parseNum(next);
          if (n === null) return;
          if (decimals === 0) n = Math.round(n);
          onChange(n);
        }}
        aria-invalid={bad || undefined}
        className={cx(CONTROL, 'tabular h-10', suffix ? 'pr-10' : '', bad && 'border-danger focus:border-danger focus:ring-danger/20')}
        {...rest}
      />
      {suffix && (
        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-faint">{suffix}</span>
      )}
    </div>
  );
}

/* ───────────── Interruptor ───────────── */

export function Switch({
  checked,
  onChange,
  label,
  description,
  disabled,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: ReactNode;
  description?: ReactNode;
  disabled?: boolean;
}) {
  const id = useId();
  const control = (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cx(
        'relative h-6 w-10 shrink-0 rounded-full transition-colors duration-200 disabled:opacity-50',
        checked ? 'bg-accent' : 'bg-surface-3',
      )}
    >
      <span
        className={cx(
          'absolute left-0.5 top-0.5 size-5 rounded-full bg-white shadow transition-transform duration-200',
          checked && 'translate-x-4',
        )}
      />
    </button>
  );
  if (!label) return control;
  return (
    <div className="flex items-center justify-between gap-4">
      <label htmlFor={id} className="min-w-0 cursor-pointer">
        <span className="block text-sm text-ink">{label}</span>
        {description && <span className="mt-0.5 block text-xs text-muted">{description}</span>}
      </label>
      {control}
    </div>
  );
}

/* ───────────── Casillas ───────────── */

/** Casilla redonda estilo lista de tareas. */
export function CheckCircle({
  checked,
  onChange,
  color,
  label,
  size = 'md',
  disabled,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** Color del borde (prioridad, asignatura…). */
  color?: string;
  label: string;
  size?: 'sm' | 'md';
  disabled?: boolean;
}) {
  const c = color ?? 'var(--border-strong)';
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        onChange(!checked);
      }}
      className={cx(
        'group relative inline-flex shrink-0 items-center justify-center rounded-full border-2 transition duration-150',
        'before:absolute before:-inset-2.5 before:content-[""] disabled:opacity-50',
        size === 'sm' ? 'size-[18px]' : 'size-[22px]',
      )}
      style={{
        borderColor: checked ? c : c,
        backgroundColor: checked ? c : `color-mix(in srgb, ${c} 10%, transparent)`,
      }}
    >
      <Check
        strokeWidth={3}
        className={cx(
          size === 'sm' ? 'size-3' : 'size-3.5',
          checked ? 'animate-check text-white' : 'text-transparent group-hover:text-current',
        )}
        style={checked ? undefined : { color: c, opacity: 0.55 }}
      />
    </button>
  );
}

/** Casilla cuadrada con etiqueta. */
export function Checkbox({
  checked,
  onChange,
  children,
  disabled,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  children?: ReactNode;
  disabled?: boolean;
}) {
  return (
    <label className={cx('flex cursor-pointer items-center gap-2.5 text-sm text-ink', disabled && 'opacity-50')}>
      <span
        className={cx(
          'inline-flex size-5 shrink-0 items-center justify-center rounded-md border transition',
          checked ? 'border-accent bg-accent text-accent-fg' : 'border-line-strong bg-surface',
        )}
      >
        {checked && <Check className="size-3.5 animate-check" strokeWidth={3} />}
      </span>
      <input
        type="checkbox"
        className="sr-only"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      {children && <span className="min-w-0">{children}</span>}
    </label>
  );
}

/* ───────────── Control segmentado ───────────── */

export interface SegmentedOption<T extends string> {
  value: T;
  label: ReactNode;
  icon?: ReactNode;
  title?: string;
}

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  size = 'md',
  block,
  className,
  ariaLabel,
}: {
  value: T;
  onChange: (value: T) => void;
  options: SegmentedOption<T>[];
  size?: 'sm' | 'md';
  block?: boolean;
  className?: string;
  ariaLabel?: string;
}) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={cx(
        'no-scrollbar inline-flex max-w-full gap-0.5 overflow-x-auto rounded-xl bg-surface-2 p-1',
        block && 'flex w-full',
        className,
      )}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={active}
            title={opt.title}
            onClick={() => onChange(opt.value)}
            className={cx(
              'inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg font-medium transition duration-150',
              size === 'sm' ? 'h-7 px-2.5 text-xs' : 'h-8 px-3 text-[13px]',
              block && 'flex-1',
              active ? 'bg-surface text-ink shadow-card' : 'text-muted hover:text-ink',
            )}
          >
            {opt.icon}
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
