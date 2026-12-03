/**
 * Gráfico de columnas (una o varias series por categoría) en SVG.
 * Barras finas con el extremo redondeado, rejilla discreta y un globo con
 * todas las series de la columna al pasar el puntero, tocar o usar las flechas.
 */
import { useEffect, useId, useState, type KeyboardEvent } from 'react';
import { ChartTooltip, textWidth, useWidth, type Tick, type TipRow } from './base';

export interface ColumnSeries {
  key: string;
  label: string;
  color: string;
  values: number[];
}

export interface ColumnCategory {
  key: string;
  label: string;
  title: string;
}

function barPath(x: number, y: number, w: number, h: number): string {
  const r = Math.min(4, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

export function ColumnChart({
  categories,
  series,
  ticks,
  formatValue,
  ariaLabel,
  height = 176,
  labelSeries,
}: {
  categories: ColumnCategory[];
  series: ColumnSeries[];
  ticks: Tick[];
  formatValue: (v: number) => string;
  ariaLabel: string;
  /** Alto de la zona de datos (sin contar el eje). */
  height?: number;
  /** Serie cuyo valor máximo se rotula (por defecto, la última). */
  labelSeries?: number;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const hintId = useId();

  const n = categories.length;
  const k = series.length;
  const yMax = ticks.length > 0 ? ticks[ticks.length - 1].value || 1 : 1;
  const left = Math.ceil(Math.max(0, ...ticks.map((t) => textWidth(t.label)))) + 10;
  const right = 8;
  const top = 20;
  const bottom = 24;
  const plotW = Math.max(0, width - left - right);
  const band = n > 0 ? plotW / n : 0;
  const gap = k > 1 ? 2 : 0;
  const pad = Math.max(2, Math.min(band * 0.32, 18));
  const barW = Math.max(1.5, Math.min(24, (band - pad - gap * (k - 1)) / Math.max(1, k)));
  const groupW = barW * k + gap * (k - 1);
  const y = (v: number) => top + height - (Math.max(0, Math.min(v, yMax)) / yMax) * height;
  const barH = (v: number) => (v > 0 ? Math.max(1.5, (Math.min(v, yMax) / yMax) * height) : 0);
  const cx = (i: number) => left + i * band + band / 2;

  // Etiquetas del eje X: solo las que caben sin pisarse.
  const labelW = Math.max(0, ...categories.map((c) => textWidth(c.label))) + 10;
  const step = band > 0 ? Math.max(1, Math.ceil(labelW / band)) : 1;

  // Rótulo directo: solo el valor más alto de la serie principal.
  const li = labelSeries ?? k - 1;
  let maxIdx = -1;
  if (series[li]) {
    series[li].values.forEach((v, i) => {
      if (v > 0 && (maxIdx < 0 || v > series[li].values[maxIdx])) maxIdx = i;
    });
  }

  // En pantallas táctiles el globo se queda hasta tocar fuera del gráfico.
  useEffect(() => {
    if (active === null) return;
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setActive(null);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [active, ref]);

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (n === 0) return;
    let next: number | null = null;
    if (e.key === 'ArrowRight') next = active === null ? 0 : Math.min(n - 1, active + 1);
    else if (e.key === 'ArrowLeft') next = active === null ? n - 1 : Math.max(0, active - 1);
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = n - 1;
    else if (e.key === 'Escape') {
      setActive(null);
      return;
    }
    if (next !== null) {
      e.preventDefault();
      setActive(next);
    }
  };

  const tipRows: TipRow[] =
    active === null ? [] : series.map((s) => ({ label: s.label, value: formatValue(s.values[active] ?? 0), color: s.color, shape: 'rect' }));
  const tipTop = active === null ? 0 : Math.min(...series.map((s) => y(s.values[active] ?? 0)));

  return (
    <div
      ref={ref}
      className="relative outline-none focus-visible:ring-2 focus-visible:ring-accent/40 rounded-lg"
      role="group"
      tabIndex={0}
      aria-label={ariaLabel}
      aria-describedby={hintId}
      onKeyDown={onKey}
      onBlur={() => setActive(null)}
    >
      <span id={hintId} className="sr-only">
        Usa las flechas izquierda y derecha para leer los valores. Los mismos datos están disponibles en la vista de tabla.
      </span>
      {width > 0 && (
        <svg width={width} height={top + height + bottom} className="block overflow-visible" aria-hidden>
          {/* Rejilla y eje Y */}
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

          {/* Columna activa */}
          {active !== null && (
            <rect x={left + active * band} y={top} width={band} height={height} fill="var(--surface-2)" rx={4} />
          )}

          {/* Barras */}
          {categories.map((c, i) => {
            const x0 = cx(i) - groupW / 2;
            return (
              <g key={c.key} className={active !== null && active !== i ? 'viz-mark viz-dim' : 'viz-mark'}>
                {series.map((s, si) => {
                  const h = barH(s.values[i] ?? 0);
                  if (h <= 0) return null;
                  return <path key={s.key} d={barPath(x0 + si * (barW + gap), top + height - h, barW, h)} fill={s.color} />;
                })}
              </g>
            );
          })}

          {/* Rótulo del máximo */}
          {maxIdx >= 0 && active === null && (
            <text
              x={Math.max(left + 14, Math.min(width - right - 14, cx(maxIdx) - groupW / 2 + li * (barW + gap) + barW / 2))}
              y={y(series[li].values[maxIdx]) - 6}
              textAnchor="middle"
              fontSize={11}
              fontWeight={600}
              className="fill-ink"
            >
              {formatValue(series[li].values[maxIdx])}
            </text>
          )}

          {/* Eje X */}
          {categories.map((c, i) =>
            i % step === 0 ? (
              <text key={c.key} x={cx(i)} y={top + height + 16} textAnchor="middle" fontSize={11} className="fill-muted">
                {c.label}
              </text>
            ) : null,
          )}

          {/* Zonas sensibles: toda la columna, no solo la barra */}
          {categories.map((c, i) => (
            <rect
              key={c.key}
              x={left + i * band}
              y={top}
              width={band}
              height={height + bottom}
              fill="transparent"
              onPointerEnter={() => setActive(i)}
              onPointerMove={() => setActive(i)}
              onPointerDown={() => setActive(i)}
              onPointerLeave={(e) => {
                if (e.pointerType === 'mouse') setActive(null);
              }}
            />
          ))}
        </svg>
      )}
      {width === 0 && <div style={{ height: top + height + bottom }} />}
      <ChartTooltip
        width={width}
        tip={active === null ? null : { x: cx(active), y: tipTop, title: categories[active]?.title ?? '', rows: tipRows }}
      />
    </div>
  );
}
