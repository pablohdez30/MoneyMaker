import { useState } from 'react';
import { LayoutDashboard, SlidersHorizontal } from 'lucide-react';
import { Button, EmptyState, IconButton, Page, cx } from '@/components/ui';
import { capitalize, fmtLong } from '@/lib/dates';
import { useData } from '@/state/store';
import { CustomizeModal } from './CustomizeModal';
import { SampleNotice, Welcome } from './Welcome';
import { useHour, useToday } from './useToday';
import { WIDE_WIDGETS, renderWidget } from './widgets';

function greeting(hour: number): string {
  if (hour >= 6 && hour < 13) return 'Buenos días';
  if (hour >= 13 && hour < 21) return 'Buenas tardes';
  return 'Buenas noches';
}

export default function HomePage() {
  const today = useToday();
  const hour = useHour();
  const userName = useData((s) => s.settings.userName);
  const onboarded = useData((s) => s.settings.onboarded);
  const widgets = useData((s) => s.settings.dashboard.widgets);
  // Si alguien llega a la bienvenida con datos ya creados, el panel se muestra igualmente debajo.
  const hasData = useData(
    (s) => s.tasks.length + s.subjects.length + s.exams.length + s.events.length + s.sessions.length + s.grades.length > 0,
  );
  const [customizing, setCustomizing] = useState(false);

  const visible = widgets.filter((w) => w.visible);
  const showDashboard = onboarded || hasData;
  const name = userName.trim();

  return (
    <Page
      title={name ? `${greeting(hour)}, ${name}` : greeting(hour)}
      subtitle={capitalize(fmtLong(today))}
      actions={
        showDashboard ? (
          <>
            <Button
              className="hidden sm:inline-flex"
              icon={<SlidersHorizontal className="size-4" />}
              onClick={() => setCustomizing(true)}
            >
              Personalizar
            </Button>
            <IconButton className="sm:hidden" label="Personalizar el inicio" onClick={() => setCustomizing(true)}>
              <SlidersHorizontal className="size-5" />
            </IconButton>
          </>
        ) : undefined
      }
    >
      {!onboarded && (
        <div className={cx(showDashboard && 'mb-6')}>
          <Welcome />
        </div>
      )}

      {showDashboard && (
        <>
          <SampleNotice />
          {visible.length === 0 ? (
            <EmptyState
              icon={<LayoutDashboard />}
              title="Has ocultado todos los elementos"
              description="Elige qué quieres ver al abrir la app: tareas de hoy, próximos exámenes, plan de estudio, tu media…"
              action={
                <Button variant="primary" icon={<SlidersHorizontal className="size-4" />} onClick={() => setCustomizing(true)}>
                  Personalizar el inicio
                </Button>
              }
            />
          ) : (
            <div className="stagger grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {visible.map((w) => (
                <div key={w.id} className={cx('min-w-0', WIDE_WIDGETS.has(w.id) ? 'col-span-full' : 'flex')}>
                  {/* Las tarjetas se estiran para igualar la altura de su fila. */}
                  <div className="min-w-0 flex-1 [&>*]:h-full">{renderWidget(w.id, today)}</div>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      <CustomizeModal open={customizing} onClose={() => setCustomizing(false)} />
    </Page>
  );
}
