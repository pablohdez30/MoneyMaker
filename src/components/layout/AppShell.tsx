import { Suspense, useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  CalendarClock,
  CalendarDays,
  ChartColumn,
  Ellipsis,
  GraduationCap,
  House,
  Library,
  ListTodo,
  Settings,
  type LucideIcon,
} from 'lucide-react';
import { APP_NAME } from '@/state/defaults';
import { useActiveCourse } from '@/state/selectors';
import { Modal } from '@/components/ui/Overlay';
import { Spinner } from '@/components/ui/Feedback';
import { cx } from '@/components/ui/cx';
import { SyncBadge } from './SyncBadge';

interface NavItem {
  to: string;
  label: string;
  short: string;
  icon: LucideIcon;
  end?: boolean;
}

export const NAV: NavItem[] = [
  { to: '/', label: 'Inicio', short: 'Inicio', icon: House, end: true },
  { to: '/tareas', label: 'Tareas', short: 'Tareas', icon: ListTodo },
  { to: '/calendario', label: 'Calendario', short: 'Calendario', icon: CalendarDays },
  { to: '/planificador', label: 'Planificador de estudio', short: 'Plan', icon: CalendarClock },
  { to: '/asignaturas', label: 'Asignaturas', short: 'Asignaturas', icon: Library },
  { to: '/notas', label: 'Notas', short: 'Notas', icon: GraduationCap },
  { to: '/estadisticas', label: 'Estadísticas', short: 'Estadísticas', icon: ChartColumn },
  { to: '/ajustes', label: 'Ajustes', short: 'Ajustes', icon: Settings },
];

const PRIMARY = NAV.slice(0, 4);
const SECONDARY = NAV.slice(4);

function Logo({ compact }: { compact?: boolean }) {
  return (
    <div className={cx('flex items-center gap-2.5', compact && 'justify-center')}>
      <span className="flex size-8 shrink-0 items-center justify-center rounded-[10px] bg-accent text-accent-fg">
        <GraduationCap className="size-[18px]" strokeWidth={2.2} />
      </span>
      {!compact && <span className="text-[17px] font-bold tracking-tight text-ink">{APP_NAME}</span>}
    </div>
  );
}

function Sidebar() {
  const course = useActiveCourse();
  return (
    <aside
      className="no-print fixed inset-y-0 left-0 z-30 hidden flex-col border-r border-line bg-surface md:flex md:w-[76px] lg:w-60"
      style={{ paddingTop: 'var(--safe-top)', paddingLeft: 'var(--safe-left)' }}
    >
      <div className="px-3 pb-3 pt-5 lg:px-5">
        <div className="lg:hidden">
          <Logo compact />
        </div>
        <div className="hidden lg:block">
          <Logo />
          {course && <p className="mt-1.5 truncate pl-[42px] text-xs text-faint">{course.name}</p>}
        </div>
      </div>
      <nav aria-label="Navegación principal" className="flex-1 space-y-0.5 overflow-y-auto px-2 py-2 lg:px-3">
        {NAV.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            title={item.label}
            className={({ isActive }) =>
              cx(
                'group flex items-center rounded-xl text-sm font-medium transition duration-150',
                'flex-col gap-1 px-1 py-2 text-[10px] lg:flex-row lg:gap-3 lg:px-3 lg:py-2 lg:text-sm',
                isActive ? 'bg-accent/10 text-accent' : 'text-muted hover:bg-surface-2 hover:text-ink',
              )
            }
          >
            <item.icon className="size-5 shrink-0" strokeWidth={1.9} />
            <span className="max-w-full truncate lg:hidden">{item.short}</span>
            <span className="hidden truncate lg:inline">{item.label}</span>
          </NavLink>
        ))}
      </nav>
      <div className="border-t border-line p-2 lg:p-3">
        <SyncBadge />
      </div>
    </aside>
  );
}

function BottomNav() {
  const [more, setMore] = useState(false);
  const location = useLocation();
  const inSecondary = SECONDARY.some((i) => location.pathname.startsWith(i.to));
  useEffect(() => setMore(false), [location.pathname]);
  const itemClass = (active: boolean) =>
    cx(
      'flex min-w-0 flex-1 flex-col items-center gap-0.5 rounded-xl py-1.5 text-[10px] font-medium transition duration-150 active:scale-95',
      active ? 'text-accent' : 'text-muted',
    );
  return (
    <>
      <nav
        aria-label="Navegación principal"
        className="no-print fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/90 backdrop-blur-xl md:hidden"
        style={{ paddingBottom: 'var(--safe-bottom)' }}
      >
        <div className="mx-auto flex max-w-lg items-stretch px-2 pt-1">
          {PRIMARY.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.end} className={({ isActive }) => itemClass(isActive)}>
              <item.icon className="size-[22px]" strokeWidth={1.9} />
              <span className="max-w-full truncate">{item.short}</span>
            </NavLink>
          ))}
          <button type="button" className={itemClass(inSecondary || more)} onClick={() => setMore(true)} aria-haspopup="dialog">
            <Ellipsis className="size-[22px]" strokeWidth={1.9} />
            <span>Más</span>
          </button>
        </div>
      </nav>
      <Modal open={more} onClose={() => setMore(false)} title="Más secciones" size="sm">
        <div className="grid grid-cols-2 gap-2">
          {SECONDARY.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                cx(
                  'flex flex-col items-start gap-2 rounded-2xl border p-3.5 text-sm font-medium transition active:scale-[0.98]',
                  isActive ? 'border-accent/40 bg-accent/10 text-accent' : 'border-line bg-surface text-ink hover:bg-surface-2',
                )
              }
            >
              <item.icon className="size-5" strokeWidth={1.9} />
              {item.label}
            </NavLink>
          ))}
        </div>
        <div className="mt-4">
          <SyncBadge expanded />
        </div>
      </Modal>
    </>
  );
}

export function PageFallback() {
  return (
    <div className="flex h-[60dvh] items-center justify-center text-muted">
      <Spinner className="size-5" />
    </div>
  );
}

/** Estructura general: navegación + contenido de la ruta activa. */
export function AppShell() {
  const location = useLocation();
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [location.pathname]);
  return (
    <div className="min-h-dvh">
      <Sidebar />
      <BottomNav />
      <div className="md:pl-[76px] lg:pl-60">
        <Suspense fallback={<PageFallback />}>
          <div key={location.pathname} className="animate-fade-in">
            <Outlet />
          </div>
        </Suspense>
      </div>
    </div>
  );
}
