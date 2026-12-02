/** Utilidades numéricas con formato español (coma decimal). */

export function uid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

export function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

/** Formatea un número con coma decimal. `decimals` fija el nº de decimales. */
export function fmtNum(n: number | null | undefined, decimals = 2, trim = false): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  return new Intl.NumberFormat('es-ES', {
    minimumFractionDigits: trim ? 0 : decimals,
    maximumFractionDigits: decimals,
    useGrouping: false,
  }).format(n);
}

/** Porcentaje sin decimales innecesarios: «30 %», «12,5 %». */
export function fmtPct(n: number | null | undefined, decimals = 1): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  return `${fmtNum(n, decimals, true)} %`;
}

/** Interpreta lo que escribe el usuario aceptando coma o punto decimal. */
export function parseNum(input: string | number | null | undefined): number | null {
  if (input === null || input === undefined) return null;
  if (typeof input === 'number') return Number.isFinite(input) ? input : null;
  const s = input.trim().replace(/\s/g, '').replace(',', '.');
  if (s === '' || !/^-?\d*\.?\d*$/.test(s) || s === '-' || s === '.') return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

export function sum(values: number[]): number {
  let t = 0;
  for (const v of values) t += v;
  return t;
}

/** Compara con tolerancia para evitar errores de coma flotante (0,1 + 0,2…). */
export function approxEq(a: number, b: number, eps = 1e-6): boolean {
  return Math.abs(a - b) <= eps;
}

/** Quita ruido de coma flotante (8.200000000001 → 8.2). */
export function tidy(n: number): number {
  return Math.round(n * 1e9) / 1e9;
}

export function pluralize(n: number, singular: string, plural: string): string {
  return `${n} ${n === 1 ? singular : plural}`;
}

export function fmtBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${fmtNum(bytes / 1024, 0)} KB`;
  return `${fmtNum(bytes / (1024 * 1024), 1, true)} MB`;
}

/** Devuelve blanco o negro según cuál contraste mejor sobre el color dado. */
export function contrastOn(hex: string): string {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex.trim());
  if (!m) return '#ffffff';
  const [r, g, b] = [m[1], m[2], m[3]].map((x) => {
    const c = parseInt(x, 16) / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum > 0.45 ? '#111111' : '#ffffff';
}

export function isHexColor(s: unknown): s is string {
  return typeof s === 'string' && /^#[0-9a-f]{6}$/i.test(s);
}
