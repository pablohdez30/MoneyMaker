import type { ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Bell,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Cloud,
  Database,
  GraduationCap,
  Info,
  LayoutDashboard,
  Palette,
  Smartphone,
  Timer,
} from 'lucide-react';
import { Card, Page, cx } from '@/components/ui';
import { APP_NAME } from '@/state/defaults';
import { AboutSection } from './AboutSection';
import { AppearanceSection } from './AppearanceSection';
import { CalendarSection } from './CalendarSection';
import { CourseSection } from './CourseSection';
import { DashboardSection } from './DashboardSection';
import { DataSection } from './DataSection';
import { InstallSection } from './InstallSection';
import { NotificationsSection } from './NotificationsSection';
import { StudySection } from './StudySection';
import { SyncSection } from './SyncSection';

interface SectionDef {
  id: string;
  label: string;
  description: string;
  icon: ReactNode;
  render: () => ReactNode;
}

const SECTIONS: SectionDef[] = [
  { id: 'apariencia', label: 'Apariencia', description: 'Tema claro u oscuro, color y tu nombre', icon: <Palette />, render: () => <AppearanceSection /> },
  { id: 'curso', label: 'Curso y evaluaciones', description: 'Curso académico, escala de notas y redondeo', icon: <GraduationCap />, render: () => <CourseSection /> },
  { id: 'estudio', label: 'Estudio y asignaturas', description: 'Horas disponibles, descansos, criterios y objetivos', icon: <Timer />, render: () => <StudySection /> },
  { id: 'notificaciones', label: 'Notificaciones', description: 'Avisos de exámenes, entregas y sesiones', icon: <Bell />, render: () => <NotificationsSection /> },
  { id: 'calendario', label: 'Calendario', description: 'Vista inicial y horario visible', icon: <CalendarDays />, render: () => <CalendarSection /> },
  { id: 'inicio', label: 'Pantalla de inicio', description: 'Qué elementos aparecen en el panel', icon: <LayoutDashboard />, render: () => <DashboardSection /> },
  { id: 'sincronizacion', label: 'Sincronización', description: 'Mismos datos en el móvil, la tableta y el ordenador', icon: <Cloud />, render: () => <SyncSection /> },
  { id: 'datos', label: 'Datos y copias', description: 'Copia de seguridad, exportar, importar y restaurar', icon: <Database />, render: () => <DataSection /> },
  { id: 'instalar', label: 'Instalar la app', description: 'iPhone, iPad, Android y ordenador', icon: <Smartphone />, render: () => <InstallSection /> },
  { id: 'acerca', label: `Acerca de ${APP_NAME}`, description: 'Versión, privacidad y cómo funciona', icon: <Info />, render: () => <AboutSection /> },
];

export default function SettingsPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const requested = params.get('seccion');
  const active = SECTIONS.find((s) => s.id === requested) ?? null;
  // En pantallas anchas siempre hay una sección abierta; en móvil se empieza por el índice.
  const shown = active ?? SECTIONS[0];

  const go = (id: string | null) => {
    const next = new URLSearchParams(params);
    if (id) next.set('seccion', id);
    else next.delete('seccion');
    // Los parámetros de un solo uso no se arrastran al cambiar de sección.
    next.delete('cfg');
    navigate({ search: next.toString() ? `?${next.toString()}` : '' }, { replace: !!active && !!id });
  };

  const nav = (
    <nav aria-label="Secciones de ajustes" className="space-y-1">
      {SECTIONS.map((s) => {
        const current = shown.id === s.id;
        return (
          <button
            key={s.id}
            type="button"
            onClick={() => go(s.id)}
            aria-current={current && !!active ? 'page' : undefined}
            className={cx(
              'flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition',
              'hover:bg-surface-2 md:py-2',
              current ? 'md:bg-accent/10 md:text-accent' : 'text-ink',
            )}
          >
            <span className={cx('flex size-9 shrink-0 items-center justify-center rounded-xl bg-surface-2 text-muted [&>svg]:size-[18px] md:size-8 md:bg-transparent', current && 'md:text-accent')}>
              {s.icon}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">{s.label}</span>
              <span className="block truncate text-xs text-muted md:hidden">{s.description}</span>
            </span>
            <ChevronRight className="size-4 shrink-0 text-faint md:hidden" />
          </button>
        );
      })}
    </nav>
  );

  return (
    <Page
      title={
        active ? (
          <span className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => go(null)}
              aria-label="Volver a Ajustes"
              className="-ml-2 inline-flex size-10 items-center justify-center rounded-lg text-muted hover:bg-surface-2 md:hidden"
            >
              <ChevronLeft className="size-5" />
            </button>
            <span className="truncate md:hidden">{active.label}</span>
            <span className="hidden md:inline">Ajustes</span>
          </span>
        ) : (
          'Ajustes'
        )
      }
      subtitle={<span className="hidden md:inline">Personaliza la app, tus cursos, los avisos y tus datos</span>}
    >
      <div className="md:grid md:grid-cols-[230px_minmax(0,1fr)] md:gap-6 lg:grid-cols-[250px_minmax(0,1fr)]">
        <div className={cx(active ? 'hidden md:block' : 'block')}>
          <Card padded={false} className="p-2 md:sticky md:top-6">
            {nav}
          </Card>
        </div>
        <div className={cx('min-w-0', active ? 'block' : 'hidden md:block')} key={shown.id}>
          <div className="animate-fade-in">
            <h2 className="mb-3 hidden text-lg font-semibold text-ink md:block">{shown.label}</h2>
            {shown.render()}
          </div>
        </div>
      </div>
    </Page>
  );
}
