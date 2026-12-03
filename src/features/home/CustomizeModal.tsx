/**
 * Personalización del panel de inicio: qué elementos se muestran y en qué
 * orden. Los cambios se guardan al momento en los ajustes (y se sincronizan).
 */
import {
  DndContext,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { ArrowDown, ArrowUp, GripVertical, RotateCcw } from 'lucide-react';
import { Button, IconButton, Modal, Switch, cx } from '@/components/ui';
import { updateSettings } from '@/state/actions';
import { WIDGETS } from '@/state/defaults';
import { useData } from '@/state/store';
import { toast } from '@/state/ui';
import type { WidgetId } from '@/types';

type WidgetPref = { id: WidgetId; visible: boolean };

function save(widgets: WidgetPref[]): void {
  updateSettings((s) => ({ ...s, dashboard: { ...s.dashboard, widgets } }));
}

function Row({
  pref,
  index,
  total,
  onToggle,
  onMove,
}: {
  pref: WidgetPref;
  index: number;
  total: number;
  onToggle: (visible: boolean) => void;
  onMove: (delta: -1 | 1) => void;
}) {
  const info = WIDGETS.find((w) => w.id === pref.id);
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: pref.id });
  if (!info) return null;
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cx(
        'flex items-center gap-2 rounded-xl border border-line bg-surface px-2 py-2',
        isDragging && 'relative z-10 shadow-pop',
      )}
    >
      <button
        type="button"
        ref={setActivatorNodeRef}
        {...attributes}
        {...listeners}
        aria-label={`Arrastrar «${info.label}» para cambiar su posición`}
        className="flex size-10 shrink-0 cursor-grab touch-none items-center justify-center rounded-lg text-faint hover:bg-surface-2 hover:text-ink active:cursor-grabbing"
      >
        <GripVertical className="size-4" />
      </button>
      <div className={cx('min-w-0 flex-1', !pref.visible && 'opacity-55')}>
        <p className="truncate text-sm font-medium text-ink">{info.label}</p>
        <p className="line-clamp-2 text-xs text-muted">{info.description}</p>
      </div>
      <div className="flex shrink-0 items-center">
        <IconButton label={`Subir «${info.label}»`} size="sm" disabled={index === 0} onClick={() => onMove(-1)}>
          <ArrowUp className="size-4" />
        </IconButton>
        <IconButton label={`Bajar «${info.label}»`} size="sm" disabled={index === total - 1} onClick={() => onMove(1)}>
          <ArrowDown className="size-4" />
        </IconButton>
      </div>
      <span className="shrink-0 pr-1" title={pref.visible ? 'Visible' : 'Oculto'}>
        <SwitchLabelled checked={pref.visible} onChange={onToggle} name={info.label} />
      </span>
    </li>
  );
}

/** Interruptor con nombre accesible propio (el del kit solo lo tiene si lleva etiqueta visible). */
function SwitchLabelled({ checked, onChange, name }: { checked: boolean; onChange: (v: boolean) => void; name: string }) {
  return (
    <span className="inline-flex" aria-label={`Mostrar «${name}»`} role="group">
      <Switch checked={checked} onChange={onChange} />
    </span>
  );
}

export function CustomizeModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const widgets = useData((s) => s.settings.dashboard.widgets);
  const sensors = useSensors(
    // Ratón y dedo por separado: el tirador tiene `touch-none`, así que basta con mover unos píxeles.
    useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const move = (from: number, to: number) => {
    if (to < 0 || to >= widgets.length || from === to) return;
    save(arrayMove(widgets, from, to));
  };

  const onDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const from = widgets.findIndex((w) => w.id === active.id);
    const to = widgets.findIndex((w) => w.id === over.id);
    if (from >= 0 && to >= 0) move(from, to);
  };

  const reset = () => {
    const previous = widgets;
    save(WIDGETS.map((w) => ({ id: w.id, visible: true })));
    toast('Panel restablecido', { action: { label: 'Deshacer', onClick: () => save(previous) } });
  };

  const visible = widgets.filter((w) => w.visible).length;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Personalizar el inicio"
      subtitle={`${visible} de ${widgets.length} elementos visibles · los cambios se guardan solos`}
      footer={
        <>
          <Button variant="ghost" icon={<RotateCcw className="size-4" />} onClick={reset} className="mr-auto">
            Restablecer
          </Button>
          <Button variant="primary" onClick={onClose}>
            Listo
          </Button>
        </>
      }
    >
      <p className="mb-3 text-[13px] text-muted">
        Elige qué quieres ver al abrir la app y arrastra (o usa las flechas) para ordenarlo.
      </p>
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <SortableContext items={widgets.map((w) => w.id)} strategy={verticalListSortingStrategy}>
          <ul className="space-y-2">
            {widgets.map((pref, index) => (
              <Row
                key={pref.id}
                pref={pref}
                index={index}
                total={widgets.length}
                onToggle={(v) => save(widgets.map((w) => (w.id === pref.id ? { ...w, visible: v } : w)))}
                onMove={(delta) => move(index, index + delta)}
              />
            ))}
          </ul>
        </SortableContext>
      </DndContext>
    </Modal>
  );
}
