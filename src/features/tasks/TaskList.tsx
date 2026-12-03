import { useMemo, useState } from 'react';
import {
  DndContext,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type Announcements,
  type DragEndEvent,
  type Modifier,
} from '@dnd-kit/core';
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { ChevronDown } from 'lucide-react';
import { Button, cx } from '@/components/ui';
import type { ISODate, Task } from '@/types';
import { TaskRow } from './TaskRow';
import { applyManualOrder, type TaskGroup } from './taskUtils';

const PAGE = 60;

/** Solo se arrastra en vertical. */
export const verticalOnly: Modifier = ({ transform }) => ({ ...transform, x: 0 });

/** Sensores de arrastre: ratón, táctil (con retardo para no romper el scroll) y teclado. */
export function useSortSensors() {
  return useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 160, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
}

export const DND_INSTRUCTIONS = {
  draggable:
    'Para reordenar, pulsa espacio o Intro, mueve el elemento con las flechas arriba y abajo y vuelve a pulsar espacio para soltarlo. Escape cancela.',
};

/** Mensajes para lectores de pantalla durante el arrastre. */
export function dndAnnouncements(nameOf: (id: string) => string, total: number): Announcements {
  const pos = (index: number | undefined) => (index === undefined ? '' : ` Posición ${index + 1} de ${total}.`);
  return {
    onDragStart: ({ active }) => `Has cogido «${nameOf(String(active.id))}».`,
    onDragOver: ({ active, over }) =>
      over ? `«${nameOf(String(active.id))}» está sobre «${nameOf(String(over.id))}».${pos(over.data.current?.sortable?.index as number | undefined)}` : undefined,
    onDragEnd: ({ active, over }) =>
      over ? `Has soltado «${nameOf(String(active.id))}».${pos(over.data.current?.sortable?.index as number | undefined)}` : `Has soltado «${nameOf(String(active.id))}».`,
    onDragCancel: ({ active }) => `Movimiento cancelado. «${nameOf(String(active.id))}» vuelve a su sitio.`,
  };
}

function SortableRow({ task, today }: { task: Task; today: ISODate }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: task.id });
  return (
    <TaskRow
      task={task}
      today={today}
      rowRef={setNodeRef}
      dragging={isDragging}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      dragHandle={{ ref: setActivatorNodeRef, props: { ...attributes, ...listeners } }}
    />
  );
}

function SortableTasks({ tasks, today }: { tasks: Task[]; today: ISODate }) {
  const sensors = useSortSensors();
  const ids = useMemo(() => tasks.map((t) => t.id), [tasks]);
  const announcements = useMemo(() => {
    const names = new Map(tasks.map((t) => [t.id, t.title.trim() || 'Sin título']));
    return dndAnnouncements((id) => names.get(id) ?? 'tarea', tasks.length);
  }, [tasks]);

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const from = ids.indexOf(String(active.id));
    const to = ids.indexOf(String(over.id));
    if (from < 0 || to < 0) return;
    applyManualOrder(arrayMove(ids, from, to));
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      modifiers={[verticalOnly]}
      onDragEnd={onDragEnd}
      accessibility={{ announcements, screenReaderInstructions: DND_INSTRUCTIONS }}
    >
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
          {tasks.map((t) => (
            <SortableRow key={t.id} task={t} today={today} />
          ))}
        </ul>
      </SortableContext>
    </DndContext>
  );
}

function GroupSection({ group, today, showHeader }: { group: TaskGroup; today: ISODate; showHeader: boolean }) {
  const [collapsed, setCollapsed] = useState(!!group.collapsed);
  const [limit, setLimit] = useState(PAGE);
  const visible = group.sortable ? group.tasks : group.tasks.slice(0, limit);
  const hidden = group.tasks.length - visible.length;
  const open = !showHeader || !collapsed;

  return (
    <section aria-label={group.label}>
      {showHeader && (
        <button
          type="button"
          aria-expanded={!collapsed}
          onClick={() => setCollapsed((v) => !v)}
          className="mb-1.5 flex h-9 w-full items-center gap-2 rounded-lg px-1 text-left transition hover:bg-surface-2"
        >
          <ChevronDown className={cx('size-4 shrink-0 text-faint transition-transform duration-200', collapsed && '-rotate-90')} aria-hidden />
          {group.color && <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: group.color }} aria-hidden />}
          <h2
            className={cx(
              'truncate text-[13px] font-semibold',
              group.tone === 'danger' ? 'text-danger' : group.tone === 'muted' ? 'text-muted' : 'text-ink',
            )}
          >
            {group.label}
          </h2>
          <span className="tabular text-xs text-faint">{group.tasks.length}</span>
        </button>
      )}
      {open &&
        (group.sortable ? (
          <SortableTasks tasks={group.tasks} today={today} />
        ) : (
          <>
            <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
              {visible.map((t) => (
                <TaskRow key={t.id} task={t} today={today} />
              ))}
            </ul>
            {hidden > 0 && (
              <div className="mt-2 flex justify-center">
                <Button variant="ghost" size="sm" onClick={() => setLimit((n) => n + PAGE)}>
                  Mostrar {Math.min(PAGE, hidden)} más ({hidden} ocultas)
                </Button>
              </div>
            )}
          </>
        ))}
    </section>
  );
}

/** Lista de tareas repartida en grupos plegables. */
export function TaskGroups({ groups, today, hideSingleHeader }: { groups: TaskGroup[]; today: ISODate; hideSingleHeader?: boolean }) {
  const showHeaders = !(hideSingleHeader && groups.length === 1);
  return (
    <div className="space-y-4">
      {groups.map((g) => (
        <GroupSection key={g.id} group={g} today={today} showHeader={showHeaders} />
      ))}
    </div>
  );
}
