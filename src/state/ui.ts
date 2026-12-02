/**
 * Estado de interfaz compartido: editor abierto, avisos emergentes y diálogos
 * de confirmación. Cualquier pantalla abre un editor con `openEditor(...)`; el
 * componente <EditorHost/> (montado una sola vez) lo muestra.
 */
import { create } from 'zustand';
import { uid } from '@/lib/format';
import type { CalEvent, Exam, GradeItem, ID, ISODate, StudyLog, StudySession, Subject, Task } from '@/types';

export type EditorRequest =
  | { kind: 'task'; id?: ID; defaults?: Partial<Task> }
  | { kind: 'event'; id?: ID; defaults?: Partial<CalEvent>; occurrenceDate?: ISODate }
  | { kind: 'exam'; id?: ID; defaults?: Partial<Exam> }
  | { kind: 'session'; id?: ID; defaults?: Partial<StudySession> }
  | { kind: 'grade'; id?: ID; defaults?: Partial<GradeItem> }
  | { kind: 'subject'; id?: ID; defaults?: Partial<Subject> }
  | { kind: 'log'; defaults?: Partial<StudyLog> };

export interface ToastItem {
  id: string;
  message: string;
  type: 'info' | 'success' | 'error' | 'warning';
  action?: { label: string; onClick: () => void };
  duration: number;
}

export interface ConfirmRequest {
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  resolve: (ok: boolean) => void;
}

interface UIState {
  editor: EditorRequest | null;
  toasts: ToastItem[];
  confirm: ConfirmRequest | null;
  /** Panel de avisos (campana) abierto. */
  inboxOpen: boolean;
}

export const useUI = create<UIState>(() => ({ editor: null, toasts: [], confirm: null, inboxOpen: false }));

export function openEditor(request: EditorRequest): void {
  useUI.setState({ editor: request });
}

export function closeEditor(): void {
  useUI.setState({ editor: null });
}

export function toast(
  message: string,
  opts: { type?: ToastItem['type']; action?: ToastItem['action']; duration?: number } = {},
): void {
  const item: ToastItem = {
    id: uid(),
    message,
    type: opts.type ?? 'info',
    action: opts.action,
    duration: opts.duration ?? (opts.action ? 6000 : 3200),
  };
  useUI.setState((s) => ({ toasts: [...s.toasts.slice(-3), item] }));
  setTimeout(() => dismissToast(item.id), item.duration);
}

export function dismissToast(id: string): void {
  useUI.setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
}

/** Diálogo de confirmación. Resuelve a true si el usuario acepta. */
export function confirmDialog(opts: Omit<ConfirmRequest, 'resolve'>): Promise<boolean> {
  return new Promise((resolve) => {
    useUI.getState().confirm?.resolve(false);
    useUI.setState({ confirm: { ...opts, resolve } });
  });
}

export function resolveConfirm(ok: boolean): void {
  const current = useUI.getState().confirm;
  useUI.setState({ confirm: null });
  current?.resolve(ok);
}

export function setInboxOpen(open: boolean): void {
  useUI.setState({ inboxOpen: open });
}

/** Props que recibe cada editor montado por <EditorHost/>. */
export interface EditorProps<K extends EditorRequest['kind']> {
  request: Extract<EditorRequest, { kind: K }>;
  onClose: () => void;
}
