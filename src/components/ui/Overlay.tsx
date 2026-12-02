import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { confirmDialog, resolveConfirm, useUI } from '@/state/ui';
import { Button, IconButton } from './Button';
import { cx } from './cx';

/* ───────────── Bloqueo del scroll de fondo ───────────── */

let locks = 0;
function lockScroll(): () => void {
  locks += 1;
  if (locks === 1) document.documentElement.style.overflow = 'hidden';
  return () => {
    locks -= 1;
    if (locks === 0) document.documentElement.style.overflow = '';
  };
}

/* ───────────── Modal (hoja inferior en móvil, diálogo en escritorio) ───────────── */

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  subtitle?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  /** Pide confirmación antes de cerrar (para no perder cambios sin guardar). */
  confirmClose?: boolean;
  /** Contenido extra en la cabecera, a la izquierda del botón de cerrar. */
  headerActions?: ReactNode;
}

const WIDTH = { sm: 'sm:max-w-sm', md: 'sm:max-w-lg', lg: 'sm:max-w-2xl', xl: 'sm:max-w-4xl' };

export function Modal({ open, onClose, title, subtitle, children, footer, size = 'md', confirmClose, headerActions }: ModalProps) {
  const panelRef = useRef<HTMLDivElement>(null);

  const requestClose = useCallback(async () => {
    if (confirmClose) {
      const ok = await confirmDialog({
        title: '¿Descartar los cambios?',
        message: 'Hay cambios sin guardar.',
        confirmLabel: 'Descartar',
        cancelLabel: 'Seguir editando',
        danger: true,
      });
      if (!ok) return;
    }
    onClose();
  }, [confirmClose, onClose]);

  useEffect(() => {
    if (!open) return;
    const unlock = lockScroll();
    const onKey = (e: KeyboardEvent) => {
      // Solo responde el modal que está encima del todo.
      if (e.key !== 'Escape' || useUI.getState().confirm) return;
      const all = document.querySelectorAll('[data-modal-panel]');
      if (all[all.length - 1] === panelRef.current) {
        e.stopPropagation();
        void requestClose();
      }
    };
    document.addEventListener('keydown', onKey);
    panelRef.current?.focus({ preventScroll: true });
    return () => {
      unlock();
      document.removeEventListener('keydown', onKey);
    };
  }, [open, requestClose]);

  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6" role="presentation">
      <div className="absolute inset-0 animate-fade-in bg-black/40 backdrop-blur-[2px]" onClick={() => void requestClose()} />
      <div
        ref={panelRef}
        data-modal-panel
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        className={cx(
          'relative flex max-h-[94dvh] w-full flex-col overflow-hidden bg-surface shadow-modal outline-none',
          'animate-sheet-in rounded-t-3xl sm:animate-pop-in sm:max-h-[88dvh] sm:rounded-2xl',
          WIDTH[size],
        )}
      >
        <div className="mx-auto mt-2 h-1 w-9 shrink-0 rounded-full bg-surface-3 sm:hidden" aria-hidden />
        {(title || headerActions) && (
          <header className="flex shrink-0 items-start gap-3 border-b border-line px-5 pb-3 pt-3 sm:pt-4">
            <div className="min-w-0 flex-1">
              {title && <h2 className="truncate text-base font-semibold text-ink">{title}</h2>}
              {subtitle && <p className="mt-0.5 truncate text-xs text-muted">{subtitle}</p>}
            </div>
            {headerActions}
            <IconButton label="Cerrar" size="sm" onClick={() => void requestClose()} className="-mr-1.5">
              <X className="size-4" />
            </IconButton>
          </header>
        )}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4">{children}</div>
        {footer && (
          <footer
            className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-line bg-surface px-5 py-3"
            style={{ paddingBottom: 'calc(0.75rem + var(--safe-bottom))' }}
          >
            {footer}
          </footer>
        )}
        {!footer && <div style={{ height: 'var(--safe-bottom)' }} className="shrink-0 sm:hidden" />}
      </div>
    </div>,
    document.body,
  );
}

/* ───────────── Confirmación global ───────────── */

export function ConfirmHost() {
  const request = useUI((s) => s.confirm);
  useEffect(() => {
    if (!request) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') resolveConfirm(false);
      if (e.key === 'Enter') resolveConfirm(true);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [request]);
  if (!request) return null;
  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-6" role="alertdialog" aria-modal="true">
      <div className="absolute inset-0 animate-fade-in bg-black/45" onClick={() => resolveConfirm(false)} />
      <div className="relative w-full max-w-sm animate-pop-in rounded-2xl bg-surface p-5 shadow-modal">
        <h2 className="text-base font-semibold text-ink">{request.title}</h2>
        {request.message && <p className="mt-1.5 whitespace-pre-line text-sm text-muted">{request.message}</p>}
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => resolveConfirm(false)}>
            {request.cancelLabel ?? 'Cancelar'}
          </Button>
          <Button variant={request.danger ? 'danger' : 'primary'} onClick={() => resolveConfirm(true)} autoFocus>
            {request.confirmLabel ?? 'Aceptar'}
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/* ───────────── Popover anclado a un elemento ───────────── */

export function Popover({
  anchor,
  open,
  onClose,
  children,
  align = 'start',
  className,
}: {
  anchor: RefObject<HTMLElement | null>;
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  align?: 'start' | 'end';
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);

  const place = useCallback(() => {
    const a = anchor.current;
    const p = ref.current;
    if (!a || !p) return;
    const r = a.getBoundingClientRect();
    const w = p.offsetWidth;
    const h = p.offsetHeight;
    const margin = 8;
    let left = align === 'end' ? r.right - w : r.left;
    left = Math.max(margin, Math.min(left, window.innerWidth - w - margin));
    let top = r.bottom + 6;
    if (top + h > window.innerHeight - margin) {
      const above = r.top - h - 6;
      top = above >= margin ? above : Math.max(margin, window.innerHeight - h - margin);
    }
    setPos({ top, left });
  }, [anchor, align]);

  useLayoutEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }
    place();
  }, [open, place, children]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (ref.current?.contains(t) || anchor.current?.contains(t)) return;
      onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, onClose, place, anchor]);

  if (!open) return null;
  return createPortal(
    <div
      ref={ref}
      className={cx(
        'fixed z-[60] max-h-[80dvh] overflow-y-auto rounded-xl border border-line bg-surface shadow-pop',
        pos ? 'animate-pop-in' : 'invisible',
        className,
      )}
      style={{ top: pos?.top ?? 0, left: pos?.left ?? 0 }}
    >
      {children}
    </div>,
    document.body,
  );
}

/* ───────────── Menú desplegable ───────────── */

export interface MenuItem {
  label: string;
  icon?: ReactNode;
  onClick: () => void;
  danger?: boolean;
  disabled?: boolean;
  /** Dibuja una línea separadora encima. */
  separator?: boolean;
}

export function Menu({
  items,
  children,
  align = 'end',
}: {
  items: MenuItem[];
  /** Función que recibe las props del botón que abre el menú. */
  children: (props: { ref: RefObject<HTMLButtonElement | null>; onClick: (e: React.MouseEvent) => void; 'aria-expanded': boolean }) => ReactNode;
  align?: 'start' | 'end';
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  return (
    <>
      {children({
        ref,
        onClick: (e) => {
          e.stopPropagation();
          setOpen((o) => !o);
        },
        'aria-expanded': open,
      })}
      <Popover anchor={ref} open={open} onClose={() => setOpen(false)} align={align} className="min-w-48 p-1">
        <div role="menu">
          {items.map((item, i) => (
            <div key={i}>
              {item.separator && <div className="my-1 border-t border-line" />}
              <button
                type="button"
                role="menuitem"
                disabled={item.disabled}
                onClick={(e) => {
                  e.stopPropagation();
                  setOpen(false);
                  item.onClick();
                }}
                className={cx(
                  'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm transition disabled:opacity-40',
                  item.danger ? 'text-danger hover:bg-danger/10' : 'text-ink hover:bg-surface-2',
                )}
              >
                {item.icon && <span className="shrink-0 [&>svg]:size-4">{item.icon}</span>}
                <span className="truncate">{item.label}</span>
              </button>
            </div>
          ))}
        </div>
      </Popover>
    </>
  );
}
