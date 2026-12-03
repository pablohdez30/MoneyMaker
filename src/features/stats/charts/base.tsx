/**
 * Piezas comunes de los gráficos: tarjeta con vista de tabla, leyenda, globo
 * de valores, medida del contenedor y cálculo de marcas de los ejes.
 */
import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { ChartColumn, Table2 } from 'lucide-react';
import { Card, EmptyState, IconButton, cx } from '@/components/ui';
import { fmtNum } from '@/lib/format';

/* ───────────── Medida del contenedor ───────────── */

export function useWidth<T extends HTMLElement>(): [RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(Math.round(el.getBoundingClientRect().width));
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const w = Math.round(entries[0].contentRect.width);
      setWidth((prev) => (prev === w ? prev : w));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width];
}

/* ───────────── Ejes ───────────── */

export interface Tick {
  value: number;
  label: string;
}

/** Marcas «redondas» de 0 hasta cubrir `max`. */
export function niceTicks(max: number, target = 4, integers = false): number[] {
  const m = max > 0 ? max : 1;
  const raw = m / target;
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  const candidates = [1, 2, 2.5, 5, 10].map((c) => c * pow);
  let step = candidates.find((c) => c >= raw - 1e-9) ?? candidates[candidates.length - 1];
  if (integers) step = Math.max(1, Math.ceil(step - 1e-9));
  const out: number[] = [];
  for (let v = 0; v < m + step - 1e-9; v += step) out.push(Math.round(v * 1e6) / 1e6);
  return out;
}

export function countTicks(max: number): Tick[] {
  return niceTicks(Math.max(max, 1), 4, true).map((value) => ({ value, label: fmtNum(value, 0) }));
}

/** Marcas para una escala de notas: siempre de 0 a la nota máxima. */
export function gradeTicks(scaleMax: number): Tick[] {
  const step = [1, 2, 2.5, 5, 10, 20, 25, 50].find((s) => scaleMax / s <= 5) ?? scaleMax;
  const out: Tick[] = [];
  for (let v = 0; v < scaleMax - 1e-9; v += step) out.push({ value: v, label: fmtNum(v, 1, true) });
  out.push({ value: scaleMax, label: fmtNum(scaleMax, 1, true) });
  return out;
}

const MINUTE_STEPS = [5, 10, 15, 30, 60, 120, 180, 240, 300, 600, 1200, 1800, 3000, 6000, 12000];

export function minutesAxisLabel(v: number): string {
  if (v === 0) return '0';
  if (v < 60) return `${v} min`;
  const h = Math.floor(v / 60);
  const m = v % 60;
  return m === 0 ? `${h} h` : `${h} h ${m}`;
}

/** Marcas para un eje de tiempo en minutos (pasos de 15 min, 1 h, 2 h…). */
export function minuteTicks(maxMin: number): Tick[] {
  const max = Math.max(maxMin, 30);
  const step = MINUTE_STEPS.find((s) => max / s <= 4) ?? MINUTE_STEPS[MINUTE_STEPS.length - 1];
  const out: Tick[] = [];
  for (let v = 0; v < max + step - 1e-9; v += step) out.push({ value: v, label: minutesAxisLabel(v) });
  return out;
}

/** Ancho aproximado de un texto de eje (11 px). */
export const textWidth = (s: string, size = 11): number => s.length * size * 0.56;

/* ───────────── Leyenda ───────────── */

export interface LegendItem {
  label: string;
  color: string;
  shape?: 'rect' | 'line' | 'dot';
}

export function Swatch({ color, shape = 'rect' }: { color: string; shape?: LegendItem['shape'] }) {
  if (shape === 'line') return <span className="inline-block h-0.5 w-3.5 shrink-0 rounded-full" style={{ backgroundColor: color }} aria-hidden />;
  if (shape === 'dot') return <span className="inline-block size-2 shrink-0 rounded-full" style={{ backgroundColor: color }} aria-hidden />;
  return <span className="inline-block size-2.5 shrink-0 rounded-[3px]" style={{ backgroundColor: color }} aria-hidden />;
}

export function Legend({ items, className }: { items: LegendItem[]; className?: string }) {
  if (items.length === 0) return null;
  return (
    <ul className={cx('flex flex-wrap gap-x-3.5 gap-y-1 text-xs text-muted', className)}>
      {items.map((it) => (
        <li key={it.label} className="inline-flex min-w-0 items-center gap-1.5">
          <Swatch color={it.color} shape={it.shape} />
          <span className="truncate">{it.label}</span>
        </li>
      ))}
    </ul>
  );
}

/* ───────────── Globo de valores ───────────── */

export interface TipRow {
  label: string;
  value: string;
  color?: string;
  shape?: LegendItem['shape'];
}

export interface Tip {
  /** Posición dentro del contenedor del gráfico, en píxeles. */
  x: number;
  y: number;
  title: string;
  rows: TipRow[];
}

export function ChartTooltip({ tip, width }: { tip: Tip | null; width: number }) {
  if (!tip) return null;
  const half = Math.min(100, Math.max(60, width / 2 - 4));
  const left = Math.max(half, Math.min(width - half, tip.x));
  const below = tip.y < 76;
  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none absolute z-20 w-max max-w-[200px] rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs shadow-pop"
      style={{ left, top: tip.y, transform: below ? 'translate(-50%, 12px)' : 'translate(-50%, calc(-100% - 10px))' }}
    >
      <p className="mb-0.5 font-medium text-muted">{tip.title}</p>
      {tip.rows.map((r, i) => (
        <p key={i} className="flex items-center gap-1.5 leading-5">
          {r.color && <Swatch color={r.color} shape={r.shape ?? 'line'} />}
          <strong className="tabular font-semibold text-ink">{r.value}</strong>
          <span className="min-w-0 truncate text-muted">{r.label}</span>
        </p>
      ))}
    </div>
  );
}

/* ───────────── Tabla alternativa ───────────── */

export interface TableData {
  head: string[];
  rows: (string | number)[][];
  /** Columnas alineadas a la derecha (por defecto, todas menos la primera). */
  caption?: string;
}

export function DataTable({ data }: { data: TableData }) {
  return (
    <div className="max-h-80 overflow-auto rounded-xl border border-line">
      <table className="w-full min-w-max border-collapse text-left text-[13px]">
        {data.caption && <caption className="sr-only">{data.caption}</caption>}
        <thead className="sticky top-0 bg-surface-2 text-xs text-muted">
          <tr>
            {data.head.map((h, i) => (
              <th key={i} scope="col" className={cx('whitespace-nowrap px-3 py-2 font-medium', i > 0 && 'text-right')}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.rows.map((row, r) => (
            <tr key={r} className="border-t border-line">
              {row.map((cell, i) =>
                i === 0 ? (
                  <th key={i} scope="row" className="max-w-[14rem] truncate px-3 py-1.5 font-normal text-ink">
                    {cell}
                  </th>
                ) : (
                  <td key={i} className="whitespace-nowrap px-3 py-1.5 text-right text-ink">
                    {cell}
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ───────────── Tarjeta de gráfico ───────────── */

export function ChartCard({
  title,
  subtitle,
  legend,
  table,
  empty,
  aside,
  children,
  className,
}: {
  title: string;
  /** Qué se mide y con qué criterio. */
  subtitle?: ReactNode;
  legend?: LegendItem[];
  /** Los mismos datos del gráfico en forma de tabla. */
  table?: TableData;
  /** Si se indica, se muestra en lugar del gráfico. */
  empty?: { icon?: ReactNode; title: string; description?: ReactNode; action?: ReactNode } | null;
  /** Controles propios de la vista (no filtran datos). */
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const [showTable, setShowTable] = useState(false);
  const canTable = !!table && table.rows.length > 0 && !empty;
  return (
    <Card className={cx('viz flex min-w-0 flex-col', className)}>
      <div className="mb-3 flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold text-ink">{title}</h3>
          {subtitle && <p className="mt-0.5 text-xs text-muted">{subtitle}</p>}
        </div>
        {aside}
        {canTable && (
          <IconButton
            size="sm"
            label={showTable ? `Ver el gráfico de «${title}»` : `Ver los datos de «${title}» en una tabla`}
            aria-pressed={showTable}
            active={showTable}
            onClick={() => setShowTable((v) => !v)}
            className="-mr-1.5 -mt-1 size-9"
          >
            {showTable ? <ChartColumn className="size-4" /> : <Table2 className="size-4" />}
          </IconButton>
        )}
      </div>
      {empty ? (
        <EmptyState className="flex-1 py-8" icon={empty.icon} title={empty.title} description={empty.description} action={empty.action} />
      ) : showTable && table ? (
        <DataTable data={table} />
      ) : (
        <>
          {legend && legend.length > 1 && <Legend items={legend} className="mb-3" />}
          <div className="min-w-0 flex-1">{children}</div>
        </>
      )}
    </Card>
  );
}
