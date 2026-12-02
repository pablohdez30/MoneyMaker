import { contrastOn, isHexColor } from '@/lib/format';
import type { Settings } from '@/types';

const LIGHT_BG = '#f7f7f5';
const DARK_BG = '#161616';

let mediaBound = false;
let lastSettings: Pick<Settings, 'theme' | 'accent'> | null = null;

export function resolvedTheme(theme: Settings['theme']): 'light' | 'dark' {
  if (theme === 'system') {
    return typeof matchMedia !== 'undefined' && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return theme;
}

/** Aplica tema y color de acento al documento y los recuerda para el siguiente arranque. */
export function applyTheme(settings: Pick<Settings, 'theme' | 'accent'>): void {
  if (typeof document === 'undefined') return;
  lastSettings = settings;
  const mode = resolvedTheme(settings.theme);
  const root = document.documentElement;
  root.dataset.theme = mode;
  const accent = isHexColor(settings.accent) ? settings.accent : '#3b6ef5';
  root.style.setProperty('--accent', accent);
  root.style.setProperty('--accent-fg', contrastOn(accent));
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', mode === 'dark' ? DARK_BG : LIGHT_BG);
  try {
    localStorage.setItem('aula.theme', settings.theme);
    localStorage.setItem('aula.accent', accent);
  } catch {
    /* almacenamiento no disponible */
  }
  if (!mediaBound && typeof matchMedia !== 'undefined') {
    mediaBound = true;
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
      if (lastSettings?.theme === 'system') applyTheme(lastSettings);
    });
  }
}
