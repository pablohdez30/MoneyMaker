import { ArrowDown, ArrowUp } from 'lucide-react';
import { Button, IconButton, Switch } from '@/components/ui';
import { updateSettings } from '@/state/actions';
import { WIDGETS } from '@/state/defaults';
import { useData } from '@/state/store';
import type { WidgetId } from '@/types';
import { Section } from './common';

export function DashboardSection() {
  const widgets = useData((s) => s.settings.dashboard.widgets);
  const save = (next: { id: WidgetId; visible: boolean }[]) => updateSettings((s) => ({ ...s, dashboard: { widgets: next } }));
  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= widgets.length) return;
    const next = [...widgets];
    [next[i], next[j]] = [next[j], next[i]];
    save(next);
  };

  return (
    <Section
      title="Elementos de la pantalla de inicio"
      description="Elige qué bloques aparecen en Inicio y en qué orden."
      action={
        <Button size="sm" variant="ghost" onClick={() => save(WIDGETS.map((w) => ({ id: w.id, visible: true })))}>
          Restablecer
        </Button>
      }
    >
      <ul className="divide-y divide-line">
        {widgets.map((w, i) => {
          const info = WIDGETS.find((x) => x.id === w.id);
          if (!info) return null;
          return (
            <li key={w.id} className="flex items-center gap-2 py-2.5 first:pt-0 last:pb-0">
              <div className="flex shrink-0 flex-col">
                <IconButton label={`Subir «${info.label}»`} size="sm" disabled={i === 0} onClick={() => move(i, -1)} className="!size-7">
                  <ArrowUp className="size-3.5" />
                </IconButton>
                <IconButton label={`Bajar «${info.label}»`} size="sm" disabled={i === widgets.length - 1} onClick={() => move(i, 1)} className="!size-7">
                  <ArrowDown className="size-3.5" />
                </IconButton>
              </div>
              <div className="min-w-0 flex-1">
                <Switch
                  checked={w.visible}
                  onChange={(visible) => save(widgets.map((x) => (x.id === w.id ? { ...x, visible } : x)))}
                  label={info.label}
                  description={info.description}
                />
              </div>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}
