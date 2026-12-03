/** Bienvenida de la primera vez y aviso de datos de ejemplo. */
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { BellRing, ChevronRight, FlaskConical, GraduationCap, MonitorSmartphone, RefreshCw, Rocket, Trash2 } from 'lucide-react';
import { Button, Card, Field, Input } from '@/components/ui';
import { updateSettings } from '@/state/actions';
import { hasSampleData, loadSampleData, removeSampleData } from '@/state/sample';
import { useData } from '@/state/store';
import { confirmDialog, toast } from '@/state/ui';

function NextStep({ to, icon, title, text }: { to: string; icon: ReactNode; title: string; text: string }) {
  return (
    <Link
      to={to}
      className="flex min-h-14 items-center gap-3 rounded-xl border border-line bg-surface px-3 py-2.5 transition hover:border-line-strong hover:bg-surface-2"
    >
      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-surface-2 text-muted [&>svg]:size-[18px]">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-ink">{title}</span>
        <span className="block text-xs text-muted">{text}</span>
      </span>
      <ChevronRight className="size-4 shrink-0 text-faint" aria-hidden />
    </Link>
  );
}

export function Welcome() {
  const stored = useData((s) => s.settings.userName);
  const [name, setName] = useState(stored);
  const [busy, setBusy] = useState(false);

  const finish = (withSample: boolean) => {
    if (busy) return;
    setBusy(true);
    try {
      if (withSample) {
        const ok = loadSampleData();
        if (!ok) toast('No se han podido cargar los datos de ejemplo: no hay ningún curso activo.', { type: 'error' });
        else toast('Datos de ejemplo cargados. Puedes eliminarlos cuando quieras.', { type: 'success' });
      }
      updateSettings({ onboarded: true, userName: name.trim() });
    } catch (err) {
      console.error('[inicio] Error en la bienvenida', err);
      toast('Ha ocurrido un error al preparar la app. Inténtalo de nuevo.', { type: 'error' });
      setBusy(false);
    }
  };

  return (
    <Card className="animate-slide-up overflow-hidden" padded={false}>
      <div className="border-b border-line bg-accent/5 px-5 py-6 sm:px-7">
        <span className="mb-3 flex size-11 items-center justify-center rounded-2xl bg-accent text-accent-fg">
          <GraduationCap className="size-6" strokeWidth={2.2} />
        </span>
        <h2 className="text-xl font-bold tracking-tight text-ink">Te damos la bienvenida a Aula</h2>
        <p className="mt-1 max-w-xl text-sm text-muted">
          Tareas, calendario, plan de estudio y notas en un solo sitio. Todo se guarda automáticamente en este dispositivo y funciona sin
          conexión.
        </p>
      </div>

      <div className="grid gap-6 px-5 py-5 sm:px-7 lg:grid-cols-2">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            finish(false);
          }}
        >
          <Field label="¿Cómo te llamas?" hint="Opcional. Solo se usa para saludarte." htmlFor="welcome-name">
            <Input
              id="welcome-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Tu nombre"
              maxLength={40}
              autoComplete="given-name"
            />
          </Field>

          <p className="mb-2 mt-5 text-[13px] font-medium text-muted">¿Cómo quieres empezar?</p>
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
            <button
              type="submit"
              disabled={busy}
              className="flex min-h-[88px] flex-col items-start gap-1 rounded-2xl border border-accent/40 bg-accent/5 p-3.5 text-left transition hover:bg-accent/10 disabled:opacity-60"
            >
              <span className="flex items-center gap-2 text-sm font-semibold text-ink">
                <Rocket className="size-4 text-accent" aria-hidden />
                Empezar de cero
              </span>
              <span className="text-xs text-muted">La app vacía, lista para tus asignaturas, tareas y exámenes.</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => finish(true)}
              className="flex min-h-[88px] flex-col items-start gap-1 rounded-2xl border border-line bg-surface p-3.5 text-left transition hover:border-line-strong hover:bg-surface-2 disabled:opacity-60"
            >
              <span className="flex items-center gap-2 text-sm font-semibold text-ink">
                <FlaskConical className="size-4 text-accent" aria-hidden />
                Cargar datos de ejemplo
              </span>
              <span className="text-xs text-muted">
                Cinco asignaturas con notas, exámenes y un plan de estudio para probarlo todo. Se eliminan con un toque cuando quieras.
              </span>
            </button>
          </div>
        </form>

        <div>
          <p className="mb-2 text-[13px] font-medium text-muted">Para sacarle todo el partido</p>
          <div className="space-y-2">
            <NextStep
              to="/ajustes?seccion=instalar"
              icon={<MonitorSmartphone />}
              title="Instalar la app"
              text="Añádela a la pantalla de inicio del iPhone, iPad o Android."
            />
            <NextStep
              to="/ajustes?seccion=notificaciones"
              icon={<BellRing />}
              title="Activar avisos"
              text="Recordatorios de exámenes, entregas y sesiones de estudio."
            />
            <NextStep
              to="/ajustes?seccion=sincronizacion"
              icon={<RefreshCw />}
              title="Sincronizar dispositivos"
              text="Los mismos datos en el móvil, la tableta y el ordenador."
            />
          </div>
        </div>
      </div>
    </Card>
  );
}

/** Aviso discreto mientras haya datos de ejemplo cargados. */
export function SampleNotice() {
  // El selector se reevalúa con cada cambio del almacén.
  const sample = useData(() => hasSampleData());
  if (!sample) return null;

  const remove = async () => {
    const ok = await confirmDialog({
      title: '¿Eliminar los datos de ejemplo?',
      message:
        'Se borrarán las asignaturas de ejemplo con sus notas, exámenes, sesiones y tiempo de estudio. Lo que hayas creado tú se conserva.',
      confirmLabel: 'Eliminar',
      danger: true,
    });
    if (!ok) return;
    removeSampleData();
    toast('Datos de ejemplo eliminados', { type: 'success' });
  };

  return (
    <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-line bg-surface-2/70 px-3.5 py-2.5 text-[13px] text-muted" role="status">
      <FlaskConical className="size-4 shrink-0 text-accent" aria-hidden />
      <span className="min-w-0 flex-1 basis-48">
        <strong className="font-semibold text-ink">Estás viendo datos de ejemplo.</strong> Sirven para probar la app; no son tuyos.
      </span>
      <Button size="sm" variant="secondary" icon={<Trash2 className="size-3.5" />} onClick={() => void remove()}>
        Eliminarlos
      </Button>
    </div>
  );
}
