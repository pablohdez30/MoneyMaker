/**
 * Gráficos en forma de lista: barras horizontales ordenadas, barras agrupadas
 * por fila, medidores frente a un objetivo y barras segmentadas.
 * Todos rotulan sus valores directamente, así que no dependen del color ni
 * de pasar el puntero para leerse.
 */
import type { ReactNode } from 'react';
import { CircleCheck, CircleDashed, Target } from 'lucide-react';
import { cx } from '@/components/ui';

const pct = (value: number, max: number) => `${Math.max(0, Math.min(100, max > 0 ? (value / max) * 100 : 0))}%`;

/* ───────────── Barras horizontales ordenadas ───────────── */

export interface HBarRow {
  key: string;
  label: string;
  value: number;
  /** Valor ya formateado. */
  display: string;
  color: string;
  /** Dato secundario (p. ej. el porcentaje sobre el total). */
  hint?: string;
}

export function HBarList({ rows, max, ariaLabel }: { rows: HBarRow[]; max: number; ariaLabel: string }) {
  return (
    <ul className="space-y-3" aria-label={ariaLabel}>
      {rows.map((r) => (
        <li key={r.key} title={`${r.label}: ${r.display}${r.hint ? ` (${r.hint})` : ''}`}>
          <div className="mb-1 flex items-baseline justify-between gap-3 text-[13px]">
            <span className="inline-flex min-w-0 items-center gap-1.5 text-ink">
              <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: r.color }} aria-hidden />
              <span className="truncate">{r.label}</span>
            </span>
            <span className="shrink-0 whitespace-nowrap">
              <strong className="tabular font-semibold text-ink">{r.display}</strong>
              {r.hint && <span className="tabular ml-1.5 text-xs text-faint">{r.hint}</span>}
            </span>
          </div>
          <div className="h-2.5">
            <div
              className="h-full min-w-[3px] rounded-r-[4px] transition-[width] duration-500 ease-out"
              style={{ width: pct(r.value, max), backgroundColor: r.color }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

/* ───────────── Barras agrupadas por fila ───────────── */

export interface GroupBar {
  key: string;
  label: string;
  value: number | null;
  display: string;
  color: string;
}

export interface GroupRow {
  key: string;
  label: string;
  color: string;
  bars: GroupBar[];
  /** Texto a la derecha del nombre (p. ej. la nota del curso). */
  trailing?: ReactNode;
}

export function GroupedBars({
  rows,
  max,
  mark,
  ariaLabel,
}: {
  rows: GroupRow[];
  max: number;
  /** Marca de referencia sobre cada barra (p. ej. el aprobado). */
  mark?: { value: number; label: string };
  ariaLabel: string;
}) {
  return (
    <ul className="space-y-4" aria-label={ariaLabel}>
      {rows.map((row) => (
        <li key={row.key}>
          <div className="mb-1.5 flex items-baseline justify-between gap-3 text-[13px]">
            <span className="inline-flex min-w-0 items-center gap-1.5 font-medium text-ink">
              <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: row.color }} aria-hidden />
              <span className="truncate">{row.label}</span>
            </span>
            {row.trailing && <span className="shrink-0 whitespace-nowrap text-xs text-muted">{row.trailing}</span>}
          </div>
          <ul className="space-y-1.5">
            {row.bars.map((b) => (
              <li key={b.key} className="flex items-center gap-2.5 text-xs" title={`${row.label} · ${b.label}: ${b.display}`}>
                <span className="w-[5.75rem] shrink-0 truncate text-muted">{b.label}</span>
                <span className="relative h-2 min-w-0 flex-1 rounded-r-[4px] bg-surface-2">
                  {b.value !== null && (
                    <span
                      className="absolute inset-y-0 left-0 min-w-[3px] rounded-r-[4px] transition-[width] duration-500 ease-out"
                      style={{ width: pct(b.value, max), backgroundColor: b.color }}
                    />
                  )}
                  {mark && (
                    <span
                      className="absolute -inset-y-1 w-px bg-line-strong"
                      style={{ left: pct(mark.value, max) }}
                      aria-hidden
                    />
                  )}
                </span>
                <span className={cx('tabular w-9 shrink-0 text-right font-semibold', b.value === null ? 'text-faint' : 'text-ink')}>
                  {b.display}
                </span>
              </li>
            ))}
          </ul>
        </li>
      ))}
      {mark && (
        <li className="flex items-center gap-1.5 text-xs text-faint" aria-hidden>
          <span className="inline-block h-3 w-px bg-line-strong" />
          {mark.label}
        </li>
      )}
    </ul>
  );
}

/* ───────────── Medidores frente a un objetivo ───────────── */

export interface MeterRow {
  key: string;
  label: string;
  color: string;
  value: number | null;
  display: string;
  target: number | null;
  targetDisplay: string;
  /** `met`: objetivo cumplido; `below`: por debajo; `none`: sin objetivo; `nodata`: sin notas. */
  status: 'met' | 'below' | 'none' | 'nodata';
  statusLabel: string;
}

export function MeterList({ rows, max, ariaLabel }: { rows: MeterRow[]; max: number; ariaLabel: string }) {
  return (
    <ul className="space-y-3.5" aria-label={ariaLabel}>
      {rows.map((r) => (
        <li key={r.key}>
          <div className="mb-1 flex items-baseline justify-between gap-3 text-[13px]">
            <span className="inline-flex min-w-0 items-center gap-1.5 text-ink">
              <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: r.color }} aria-hidden />
              <span className="truncate">{r.label}</span>
            </span>
            <span className="shrink-0 whitespace-nowrap">
              <strong className={cx('tabular font-semibold', r.value === null ? 'text-faint' : 'text-ink')}>{r.display}</strong>
              {r.target !== null && <span className="tabular ml-1.5 text-xs text-faint">objetivo {r.targetDisplay}</span>}
            </span>
          </div>
          <div
            className="relative h-2.5 rounded-r-[4px] bg-surface-2"
            role="img"
            aria-label={`${r.label}: ${r.display}${r.target !== null ? `, objetivo ${r.targetDisplay}` : ''}. ${r.statusLabel}`}
          >
            {r.value !== null && (
              <div
                className="absolute inset-y-0 left-0 min-w-[3px] rounded-r-[4px] transition-[width] duration-500 ease-out"
                style={{ width: pct(r.value, max), backgroundColor: r.color }}
              />
            )}
            {r.target !== null && (
              <span
                className="absolute -inset-y-1 w-0.5 -translate-x-1/2 rounded-full bg-ink"
                style={{ left: pct(r.target, max), boxShadow: '0 0 0 2px var(--surface)' }}
                aria-hidden
              />
            )}
          </div>
          <p
            className={cx(
              'mt-1 inline-flex items-center gap-1 text-xs',
              r.status === 'met' ? 'text-ok' : r.status === 'below' ? 'text-warn' : 'text-faint',
            )}
          >
            {r.status === 'met' ? (
              <CircleCheck className="size-3.5" aria-hidden />
            ) : r.status === 'below' ? (
              <Target className="size-3.5" aria-hidden />
            ) : (
              <CircleDashed className="size-3.5" aria-hidden />
            )}
            {r.statusLabel}
          </p>
        </li>
      ))}
    </ul>
  );
}

/* ───────────── Barras segmentadas (un todo dividido en partes) ───────────── */

export interface Segment {
  key: string;
  label: string;
  color: string;
  count: number;
}

export interface SegmentRow {
  key: string;
  label: string;
  color: string;
  total: number;
  /** Resumen a la derecha (p. ej. «62 % · 8 temas»). */
  trailing: string;
  segments: Segment[];
}

export function SegmentedList({ rows, ariaLabel }: { rows: SegmentRow[]; ariaLabel: string }) {
  return (
    <ul className="space-y-3.5" aria-label={ariaLabel}>
      {rows.map((r) => {
        const parts = r.segments.filter((s) => s.count > 0);
        const summary = parts.map((s) => `${s.label}: ${s.count}`).join(', ');
        return (
          <li key={r.key}>
            <div className="mb-1.5 flex items-baseline justify-between gap-3 text-[13px]">
              <span className="inline-flex min-w-0 items-center gap-1.5 text-ink">
                <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: r.color }} aria-hidden />
                <span className="truncate">{r.label}</span>
              </span>
              <span className="tabular shrink-0 whitespace-nowrap text-xs text-muted">{r.trailing}</span>
            </div>
            <div className="flex h-2.5 gap-0.5 overflow-hidden rounded-full" role="img" aria-label={`${r.label}. ${summary}`}>
              {parts.map((s) => (
                <span
                  key={s.key}
                  className="h-full min-w-[4px]"
                  style={{ flexGrow: s.count, flexBasis: 0, backgroundColor: s.color }}
                  title={`${s.label}: ${s.count} de ${r.total} (${Math.round((s.count / r.total) * 100)} %)`}
                />
              ))}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
