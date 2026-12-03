import { memo, useState, type CSSProperties, type HTMLAttributes, type Ref } from 'react';
import {
  Bell,
  CalendarClock,
  CalendarDays,
  ChevronRight,
  CircleCheck,
  Clock,
  Copy,
  Ellipsis,
  Flag,
  GripVertical,
  Link2,
  Paperclip,
  Pencil,
  Play,
  Repeat,
  RotateCcw,
  Sunrise,
  Trash2,
} from 'lucide-react';
import { Badge, CheckCircle, IconButton, Menu, ProgressBar, SubjectBadge, cx, dateLabel, type MenuItem } from '@/components/ui';
import { addDaysISO, fmtDuration, relativeDay } from '@/lib/dates';
import { priorityInfo, taskKindLabel } from '@/lib/labels';
import { describeRecurrence } from '@/lib/recurrence';
import { duplicateTask, saveTask, setTaskStatus } from '@/state/actions';
import { isOverdue } from '@/state/selectors';
import { openEditor, toast } from '@/state/ui';
import type { ISODate, Task } from '@/types';
import { completeTask, removeTaskWithUndo, toggleSubtaskWithFeedback } from './taskUtils';

export interface DragHandleProps {
  ref: Ref<HTMLButtonElement>;
  props: HTMLAttributes<HTMLButtonElement>;
}

interface TaskRowProps {
  task: Task;
  today: ISODate;
  /** Si se indica, la fila muestra un asa para reordenarla arrastrando. */
  dragHandle?: DragHandleProps;
  dragging?: boolean;
  style?: CSSProperties;
  rowRef?: Ref<HTMLLIElement>;
}

function TaskRowBase({ task, today, dragHandle, dragging, style, rowRef }: TaskRowProps) {
  const [expanded, setExpanded] = useState(false);
  const done = task.status === 'done';
  const overdue = isOverdue(task, today);
  const priority = priorityInfo(task.priority);
  const subDone = task.subtasks.filter((s) => s.done).length;
  const subTotal = task.subtasks.length;
  const title = task.title.trim() || 'Sin título';
  const startsLater = !done && !!task.startDate && task.startDate > today;

  const open = () => openEditor({ kind: 'task', id: task.id });

  const toggleDone = (checked: boolean) => {
    if (checked) completeTask(task);
    else {
      setTaskStatus(task.id, 'pending');
      toast('Tarea marcada como pendiente');
    }
  };

  const items: MenuItem[] = [
    { label: 'Editar', icon: <Pencil />, onClick: open },
    {
      label: 'Duplicar',
      icon: <Copy />,
      onClick: () => {
        const copy = duplicateTask(task.id);
        if (copy) toast('Tarea duplicada', { type: 'success', action: { label: 'Editar', onClick: () => openEditor({ kind: 'task', id: copy.id }) } });
      },
    },
  ];
  if (!done) {
    items.push(
      task.status === 'pending'
        ? { label: 'Empezar (en proceso)', icon: <Play />, separator: true, onClick: () => setTaskStatus(task.id, 'in_progress') }
        : { label: 'Volver a pendiente', icon: <RotateCcw />, separator: true, onClick: () => setTaskStatus(task.id, 'pending') },
      { label: 'Completar', icon: <CircleCheck />, onClick: () => completeTask(task) },
    );
    if (task.dueDate !== today) {
      items.push({ label: 'Mover a hoy', icon: <CalendarDays />, separator: true, onClick: () => saveTask({ ...task, dueDate: today, startDate: task.startDate && task.startDate > today ? today : task.startDate }) });
    }
    const tomorrow = addDaysISO(today, 1);
    if (task.dueDate !== tomorrow) {
      items.push({ label: 'Posponer a mañana', icon: <Sunrise />, separator: task.dueDate === today, onClick: () => saveTask({ ...task, dueDate: tomorrow }) });
    }
  } else {
    items.push({ label: 'Marcar como pendiente', icon: <RotateCcw />, separator: true, onClick: () => toggleDone(false) });
  }
  items.push({ label: 'Eliminar', icon: <Trash2 />, danger: true, separator: true, onClick: () => removeTaskWithUndo(task) });

  return (
    <li
      ref={rowRef}
      style={style}
      data-task-id={task.id}
      className={cx(
        'group relative flex items-start gap-2.5 bg-surface px-3 py-3 transition-colors sm:gap-3 sm:px-4',
        dragging ? 'z-10 rounded-xl shadow-pop ring-1 ring-line' : 'hover:bg-surface-2/50',
      )}
    >
      {dragHandle && (
        <button
          type="button"
          ref={dragHandle.ref}
          {...dragHandle.props}
          aria-label={`Reordenar: ${title}`}
          title="Arrastra para reordenar"
          className="-ml-1.5 mt-[-7px] flex h-10 w-7 shrink-0 cursor-grab touch-none items-center justify-center rounded-lg text-faint transition hover:bg-surface-2 hover:text-ink active:cursor-grabbing"
        >
          <GripVertical className="size-4" />
        </button>
      )}

      <div className="flex h-[22px] shrink-0 items-center">
        <CheckCircle
          checked={done}
          onChange={toggleDone}
          color={priority.color}
          label={done ? `Marcar como pendiente: ${title}` : `Completar: ${title}`}
        />
      </div>

      <div className="min-w-0 flex-1 cursor-pointer" onClick={open}>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            open();
          }}
          className={cx(
            'block max-w-full text-left text-[15px] font-medium leading-snug [overflow-wrap:anywhere]',
            done ? 'text-muted line-through decoration-faint' : 'text-ink',
          )}
        >
          {title}
        </button>
        {task.description.trim() && (
          <p className="mt-0.5 line-clamp-1 text-[13px] text-muted [overflow-wrap:anywhere]">{task.description.trim()}</p>
        )}

        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
          {task.dueDate && (
            <span
              className={cx('inline-flex items-center gap-1 whitespace-nowrap', overdue && 'font-medium text-danger')}
              title={overdue ? `Atrasada: ${relativeDay(task.dueDate, today)}` : undefined}
            >
              <CalendarDays className="size-3.5" aria-hidden />
              {dateLabel(task.dueDate)}
              {task.dueTime && <span className="tabular">· {task.dueTime}</span>}
            </span>
          )}
          {startsLater && (
            <span className="inline-flex items-center gap-1 whitespace-nowrap" title="Fecha de inicio">
              <CalendarClock className="size-3.5" aria-hidden />
              Empieza {dateLabel(task.startDate).toLowerCase()}
            </span>
          )}
          <SubjectBadge subjectId={task.subjectId} />
          {task.kind !== 'task' && <Badge>{taskKindLabel(task.kind)}</Badge>}
          {task.status === 'in_progress' && <Badge tone="accent">En proceso</Badge>}
          {!done && task.priority !== 'medium' && (
            <span className="inline-flex items-center gap-1 whitespace-nowrap font-medium" style={{ color: priority.color }}>
              <Flag className="size-3.5" aria-hidden />
              {priority.label}
            </span>
          )}
          {task.durationMin !== null && task.durationMin > 0 && (
            <span className="inline-flex items-center gap-1 whitespace-nowrap" title="Duración estimada">
              <Clock className="size-3.5" aria-hidden />
              {fmtDuration(task.durationMin)}
            </span>
          )}
          {task.recurrence && (
            <span className="inline-flex items-center gap-1 whitespace-nowrap" title={describeRecurrence(task.recurrence, task.dueDate ?? undefined)}>
              <Repeat className="size-3.5" aria-label="Se repite" />
              <span className="hidden sm:inline">Se repite</span>
            </span>
          )}
          {task.reminders.length > 0 && !done && (
            <span className="inline-flex items-center gap-1" title={`${task.reminders.length} ${task.reminders.length === 1 ? 'recordatorio' : 'recordatorios'}`}>
              <Bell className="size-3.5" aria-label="Recordatorios" />
              <span className="tabular">{task.reminders.length}</span>
            </span>
          )}
          {task.links.length > 0 && (
            <span className="inline-flex items-center gap-1" title={`${task.links.length} ${task.links.length === 1 ? 'enlace' : 'enlaces'}`}>
              <Link2 className="size-3.5" aria-label="Enlaces" />
              <span className="tabular">{task.links.length}</span>
            </span>
          )}
          {task.attachments.length > 0 && (
            <span className="inline-flex items-center gap-1" title={`${task.attachments.length} ${task.attachments.length === 1 ? 'archivo adjunto' : 'archivos adjuntos'}`}>
              <Paperclip className="size-3.5" aria-label="Archivos adjuntos" />
              <span className="tabular">{task.attachments.length}</span>
            </span>
          )}
        </div>

        {subTotal > 0 && (
          <div onClick={(e) => e.stopPropagation()} className="cursor-default">
            <button
              type="button"
              aria-expanded={expanded}
              onClick={() => setExpanded((v) => !v)}
              className="-ml-1 mt-1 flex h-10 w-full max-w-xs items-center gap-2 rounded-lg pl-1 pr-2 text-xs text-muted transition hover:bg-surface-2 hover:text-ink sm:h-8"
            >
              <ChevronRight className={cx('size-3.5 shrink-0 transition-transform duration-200', expanded && 'rotate-90')} aria-hidden />
              <ProgressBar value={subDone / subTotal} height={5} color={subDone === subTotal ? 'var(--ok)' : undefined} label="Progreso de las subtareas" />
              <span className="tabular shrink-0 whitespace-nowrap">
                {subDone}/{subTotal}
                <span className="sr-only"> subtareas hechas</span>
              </span>
            </button>
            {expanded && (
              <ul className="mb-1 animate-fade-in">
                {task.subtasks.map((s) => (
                  <li key={s.id}>
                    <div
                      role="presentation"
                      onClick={() => toggleSubtaskWithFeedback(task, s.id)}
                      className="-ml-1 flex min-h-10 cursor-pointer items-center gap-2.5 rounded-lg px-1.5 py-1.5 text-[13px] transition hover:bg-surface-2 sm:min-h-8"
                    >
                      <CheckCircle
                        size="sm"
                        checked={s.done}
                        onChange={() => toggleSubtaskWithFeedback(task, s.id)}
                        label={s.done ? `Desmarcar: ${s.title}` : `Marcar como hecha: ${s.title}`}
                        color={s.done ? 'var(--ok)' : undefined}
                      />
                      <span className={cx('min-w-0 flex-1 [overflow-wrap:anywhere]', s.done ? 'text-faint line-through' : 'text-ink')}>
                        {s.title || 'Sin título'}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      <Menu items={items}>
        {(trigger) => (
          <IconButton
            {...trigger}
            label={`Más acciones: ${title}`}
            aria-haspopup="menu"
            className="-mr-1.5 -mt-2 text-faint sm:-mr-2"
          >
            <Ellipsis className="size-[18px]" />
          </IconButton>
        )}
      </Menu>
    </li>
  );
}

export const TaskRow = memo(TaskRowBase);
