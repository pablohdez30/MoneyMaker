/**
 * Gráfico de líneas sobre un eje de fechas, en SVG. Cada punto es un dato real
 * (una nota); la línea los une en orden cronológico. Una guía vertical se
 * ajusta a la fecha más cercana al puntero y muestra todos los valores de ese día.
 */
import { useEffect, useId, useMemo, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { addDaysISO, diffDays, fmtDate } from '@/lib/dates';
import type { ISODate } from '@/types';
import { ChartTooltip, textWidth, useWidth, type Tick, type TipRow } from './base';

export interface LinePoint {
  date: ISODate;
  value: number;
  /** Nombre del dato (p. ej. «Parcial 1»). */
  label: string;
}

export interface LineSeries {
  key: string;
  label: string;
  color: string;
  points: LinePoint[];
  /** `dots`: solo puntos de contexto, sin línea. */
  mode?: 'line' | 'dots';
}

export interface RefLine {
  value: number;
  label: string;
}

export function LineChart({
  series,
  ticks,
  refLines = [],
  formatValue,
  ariaLabel,
  height = 200,
}: {
  series: LineSeries[];
  ticks: Tick[];
  refLines?: RefLine[];
  formatValue: (v: number) => string;
  ariaLabel: string;
  height?: number;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<ISODate | null>(null);
  const hintId = useId();

  const dates = useMemo(() => {
    const set = new Set<ISODate>();
    for (const s of series) for (const p of s.points) set.add(p.date);
    return [...set].sort();
  }, [series]);

  const yMax = ticks.length > 0 ? ticks[ticks.length - 1].value || 1 : 1;
  const left = Math.ceil(Math.max(0, ...ticks.map((t) => textWidth(t.label)))) + 10;
  const lines = series.filter((s) => s.mode !== 'dots' && s.points.length > 0);
  const endLabels = lines.length > 0 && lines.length <= 4;
  const right = endLabels ? Math.ceil(Math.max(0, ...lines.map((s) => textWidth(formatValue(s.points[s.points.length - 1].value), 11)))) + 14 : 10;
  const top = 14;
  const bottom = 24;
  const plotW = Math.max(0, width - left - right);

  let min = dates[0] ?? '';
  let max = dates[dates.length - 1] ?? '';
  if (min && min === max) {
    min = addDaysISO(min, -1);
    max = addDaysISO(max, 1);
  }
  const span = min && max ? Math.max(1, diffDays(max, min)) : 1;
  const x = (d: ISODate) => left + (diffDays(d, min) / span) * plotW;
  const y = (v: number) => top + height - (Math.max(0, Math.min(v, yMax)) / yMax) * height;

  // Marcas del eje X repartidas en el tiempo.
  const xTicks = useMemo(() => {
    if (!min || plotW <= 0) return [] as ISODate[];
    const count = Math.max(2, Math.min(5, Math.floor(plotW / 84)));
    const out: ISODate[] = [];
    for (let i = 0; i < count; i++) {
      const d = addDaysISO(min, Math.round((span * i) / (count - 1)));
      if (!out.includes(d)) out.push(d);
    }
    return out;
  }, [min, span, plotW]);
  const xPattern = span > 300 ? 'MMM yy' : 'd MMM';

  // Rótulos al final de cada línea; si dos quedan pegados, el segundo se omite
  // (el valor sigue en la leyenda, el globo y la tabla).
  const endLabelItems: { key: string; px: number; py: number; text: string }[] = [];
  if (endLabels && width > 0) {
    const items = lines
      .map((s) => {
        const last = s.points[s.points.length - 1];
        return { key: s.key, px: x(last.date), py: y(last.value), text: formatValue(last.value) };
      })
      .sort((a, b) => a.py - b.py);
    for (const it of items) {
      const prev = endLabelItems[endLabelItems.length - 1];
      if (!prev || Math.abs(it.py - prev.py) >= 13) endLabelItems.push(it);
    }
  }

  useEffect(() => {
    if (active === null) return;
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setActive(null);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [active, ref]);

  const nearest = (clientX: number): ISODate | null => {
    const el = ref.current;
    if (!el || dates.length === 0) return null;
    const px = clientX - el.getBoundingClientRect().left;
    let best = dates[0];
    let bestDist = Infinity;
    for (const d of dates) {
      const dist = Math.abs(x(d) - px);
      if (dist < bestDist) {
        bestDist = dist;
        best = d;
      }
    }
    return best;
  };

  const onPointer = (e: ReactPointerEvent<SVGRectElement>) => setActive(nearest(e.clientX));

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (dates.length === 0) return;
    const i = active === null ? -1 : dates.indexOf(active);
    let next: number | null = null;
    if (e.key === 'ArrowRight') next = i < 0 ? 0 : Math.min(dates.length - 1, i + 1);
    else if (e.key === 'ArrowLeft') next = i < 0 ? dates.length - 1 : Math.max(0, i - 1);
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = dates.length - 1;
    else if (e.key === 'Escape') {
      setActive(null);
      return;
    }
    if (next !== null) {
      e.preventDefault();
      setActive(dates[next]);
    }
  };

  const tipRows: TipRow[] = [];
  let tipY = top + height;
  if (active !== null) {
    for (const s of series) {
      for (const p of s.points) {
        if (p.date !== active) continue;
        tipRows.push({
          label: p.label && p.label !== s.label ? `${s.label} · ${p.label}` : s.label,
          value: formatValue(p.value),
          color: s.color,
          shape: s.mode === 'dots' ? 'dot' : 'line',
        });
        tipY = Math.min(tipY, y(p.value));
      }
    }
  }
  const shownRows = tipRows.length > 6 ? [...tipRows.slice(0, 5), { label: `y ${tipRows.length - 5} más (ver tabla)`, value: '…' }] : tipRows;

  return (
    <div
      ref={ref}
      className="relative rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
      role="group"
      tabIndex={0}
      aria-label={ariaLabel}
      aria-describedby={hintId}
      onKeyDown={onKey}
      onBlur={() => setActive(null)}
    >
      <span id={hintId} className="sr-only">
        Usa las flechas izquierda y derecha para recorrer las fechas. Los mismos datos están disponibles en la vista de tabla.
      </span>
      {width > 0 ? (
        <svg width={width} height={top + height + bottom} className="block overflow-visible" aria-hidden>
          {ticks.map((t) => (
            <g key={t.value}>
              <line
                x1={left}
                x2={width - right}
                y1={y(t.value)}
                y2={y(t.value)}
                stroke={t.value === 0 ? 'var(--border-strong)' : 'var(--border)'}
                strokeWidth={1}
                shapeRendering="crispEdges"
              />
              <text x={left - 8} y={y(t.value)} dy="0.32em" textAnchor="end" fontSize={11} className="fill-faint">
                {t.label}
              </text>
            </g>
          ))}

          {/* Umbrales (aprobado, objetivo): discontinuos para distinguirlos de la rejilla */}
          {refLines.map((r) => (
            <g key={r.label}>
              <line x1={left} x2={width - right} y1={y(r.value)} y2={y(r.value)} stroke="var(--muted)" strokeWidth={1} strokeDasharray="4 4" />
              <text x={left + 4} y={y(r.value) - 4} fontSize={10.5} className="fill-muted">
                {r.label}
              </text>
            </g>
          ))}

          {xTicks.map((d, i) => (
            <text
              key={d}
              x={x(d)}
              y={top + height + 16}
              textAnchor={i === 0 ? 'start' : i === xTicks.length - 1 ? 'end' : 'middle'}
              fontSize={11}
              className="fill-muted"
            >
              {fmtDate(d, xPattern)}
            </text>
          ))}

          {active !== null && (
            <line x1={x(active)} x2={x(active)} y1={top} y2={top + height} stroke="var(--border-strong)" strokeWidth={1} />
          )}

          {series.map((s) => {
            if (s.points.length === 0) return null;
            const dots = s.mode === 'dots';
            const d = s.points.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(p.date).toFixed(1)},${y(p.value).toFixed(1)}`).join('');
            return (
              <g key={s.key}>
                {!dots && s.points.length > 1 && (
                  <path d={d} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
                )}
                {s.points.map((p, i) => {
                  const on = active === p.date;
                  return (
                    <circle
                      key={i}
                      cx={x(p.date)}
                      cy={y(p.value)}
                      r={dots ? (on ? 4.5 : 3.5) : on ? 5.5 : 4}
                      fill={s.color}
                      stroke="var(--surface)"
                      strokeWidth={2}
                    />
                  );
                })}
              </g>
            );
          })}

          {endLabelItems.map((it) => (
            <text key={it.key} x={it.px + 9} y={it.py} dy="0.32em" fontSize={11} fontWeight={600} className="fill-ink">
              {it.text}
            </text>
          ))}

          <rect
            x={left - 6}
            y={top - 6}
            width={plotW + 12 + (right - 6)}
            height={height + bottom + 6}
            fill="transparent"
            onPointerEnter={onPointer}
            onPointerMove={onPointer}
            onPointerDown={onPointer}
            onPointerLeave={(e) => {
              if (e.pointerType === 'mouse') setActive(null);
            }}
          />
        </svg>
      ) : (
        <div style={{ height: top + height + bottom }} />
      )}
      <ChartTooltip
        width={width}
        tip={
          active === null || shownRows.length === 0
            ? null
            : { x: x(active), y: tipY, title: fmtDate(active, "d 'de' MMMM 'de' yyyy"), rows: shownRows }
        }
      />
    </div>
  );
}
