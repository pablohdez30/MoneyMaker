/** Representaciones de una entrada del calendario (ficha, bloque horario y fila de lista). */
import type { CSSProperties } from 'react';
import { useDraggable } from '@dnd-kit/core';
import { MapPin, Repeat } from 'lucide-react';
import { cx } from '@/components/ui';
import { entryTypeInfo, type CalEntry } from '@/lib/calendar';
import { useSubjectMap } from '@/state/selectors';
import { TYPE_ICON, chipStyle, timeLabel, useCal, type Positioned } from './shared';

const NO_CALLOUT: CSSProperties = { WebkitTouchCallout: 'none' };

/** Hace arrastrable una entrada (si se puede mover). */
function useEntryDrag(entry: CalEntry, enabled = true) {
  const active = enabled && entry.movable;
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: entry.key,
    data: { entry },
    disabled: !active,
  });
  return {
    ref: setNodeRef,
    props: active ? { ...attributes, ...listeners } : {},
    isDragging,
  };
}

function entryTitle(entry: CalEntry): string {
  const type = entryTypeInfo(entry.type).label;
  const move = entry.movable ? ' · Mantén pulsado y arrastra para moverla' : '';
  return `${entry.title} · ${type} · ${timeLabel(entry)}${move}`;
}

/* ───────────── Ficha de una línea (mes y fila «todo el día») ───────────── */

export function EntryChip({ entry, showTime = true, dense = false }: { entry: CalEntry; showTime?: boolean; dense?: boolean }) {
  const ctx = useCal();
  const drag = useEntryDrag(entry);
  const Icon = TYPE_ICON[entry.type];
  return (
    <button
      ref={drag.ref}
      type="button"
      {...drag.props}
      title={entryTitle(entry)}
      onClick={(e) => {
        e.stopPropagation();
        ctx.openEntry(entry, e.currentTarget);
      }}
      className={cx(
        'flex w-full min-w-0 shrink-0 select-none items-center gap-1 rounded-md pl-2 pr-1.5 text-left leading-none transition hover:brightness-[0.97]',
        dense ? 'h-5 text-[11px]' : 'h-[22px] text-[11.5px]',
        entry.type === 'exam' && 'font-semibold',
        entry.done && 'opacity-55',
        drag.isDragging && 'opacity-30',
      )}
      style={{ ...chipStyle(entry), ...NO_CALLOUT }}
    >
      <Icon className="size-3 shrink-0" style={{ color: entry.color }} aria-hidden />
      {showTime && entry.start && <span className="tabular shrink-0 text-muted">{entry.start}</span>}
      <span className={cx('truncate', entry.done && 'line-through')}>{entry.title}</span>
    </button>
  );
}

/* ───────────── Bloque en la rejilla horaria ───────────── */

export function TimeBlock({ item }: { item: Positioned }) {
  const { entry, top, height, col, cols } = item;
  const ctx = useCal();
  const drag = useEntryDrag(entry);
  const Icon = TYPE_ICON[entry.type];
  const tall = height >= 40;
  const veryTall = height >= 62;
  return (
    <div
      className="absolute z-[1] p-px"
      style={{ top, height, left: `${(col / cols) * 100}%`, width: `${100 / cols}%` }}
    >
      <button
        ref={drag.ref}
        type="button"
        {...drag.props}
        title={entryTitle(entry)}
        onClick={(e) => {
          e.stopPropagation();
          ctx.openEntry(entry, e.currentTarget);
        }}
        className={cx(
          'flex h-full w-full select-none flex-col overflow-hidden rounded-md pl-2 pr-1 text-left transition hover:brightness-[0.97]',
          tall ? 'py-1' : 'justify-center',
          entry.done && 'opacity-55',
          drag.isDragging && 'opacity-30',
        )}
        style={{ ...chipStyle(entry), ...NO_CALLOUT }}
      >
        <span className={cx('flex min-w-0 items-center gap-1 text-[11.5px] leading-tight', entry.type === 'exam' ? 'font-semibold' : 'font-medium')}>
          <Icon className="size-3 shrink-0" style={{ color: entry.color }} aria-hidden />
          <span className={cx(tall ? 'line-clamp-2' : 'truncate', entry.done && 'line-through')}>{entry.title}</span>
        </span>
        {tall && <span className="tabular mt-0.5 truncate text-[10.5px] leading-tight text-muted">{timeLabel(entry)}</span>}
        {veryTall && entry.location && (
          <span className="mt-0.5 flex min-w-0 items-center gap-0.5 text-[10.5px] leading-tight text-muted">
            <MapPin className="size-2.5 shrink-0" aria-hidden />
            <span className="truncate">{entry.location}</span>
          </span>
        )}
      </button>
    </div>
  );
}

/* ───────────── Copia que sigue al dedo o al ratón mientras se arrastra ───────────── */

export function EntryPreview({ entry }: { entry: CalEntry }) {
  const Icon = TYPE_ICON[entry.type];
  return (
    <div
      className="pointer-events-none flex h-full min-h-[22px] w-full min-w-[96px] cursor-grabbing items-start gap-1 overflow-hidden rounded-md py-1 pl-2 pr-1.5 text-[11.5px] font-medium leading-tight shadow-pop ring-2 ring-accent/60"
      style={chipStyle(entry)}
    >
      <Icon className="mt-px size-3 shrink-0" style={{ color: entry.color }} aria-hidden />
      <span className="truncate">{entry.title}</span>
    </div>
  );
}

/* ───────────── Fila de lista (agenda y día seleccionado en móvil) ───────────── */

export function EntryRow({ entry, draggable = false }: { entry: CalEntry; draggable?: boolean }) {
  const ctx = useCal();
  const drag = useEntryDrag(entry, draggable);
  const subjects = useSubjectMap();
  const Icon = TYPE_ICON[entry.type];
  const subject = entry.subjectId ? subjects.get(entry.subjectId) : undefined;
  const type = entryTypeInfo(entry.type).label;
  const meta = [type, subject && entry.type !== 'class' ? subject.name : null].filter(Boolean).join(' · ');
  return (
    <button
      ref={drag.ref}
      type="button"
      {...drag.props}
      onClick={(e) => {
        e.stopPropagation();
        ctx.openEntry(entry, e.currentTarget);
      }}
      className={cx(
        'flex min-h-12 w-full select-none items-center gap-3 rounded-xl px-2 py-1.5 text-left transition hover:bg-surface-2 active:bg-surface-3',
        entry.done && 'opacity-55',
        drag.isDragging && 'opacity-30',
      )}
      style={NO_CALLOUT}
    >
      <span className="tabular w-[52px] shrink-0 text-right text-xs leading-tight text-muted">
        {entry.allDay || !entry.start ? (
          'Todo el día'
        ) : (
          <>
            <span className="block font-medium text-ink">{entry.start}</span>
            {entry.end && entry.end !== entry.start && <span className="block">{entry.end}</span>}
          </>
        )}
      </span>
      <span className="h-9 w-1 shrink-0 rounded-full" style={{ backgroundColor: entry.color }} aria-hidden />
      <span className="min-w-0 flex-1">
        <span className={cx('block truncate text-sm text-ink', entry.type === 'exam' ? 'font-semibold' : 'font-medium', entry.done && 'line-through')}>
          {entry.title}
        </span>
        <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted">
          <span className="truncate">{meta}</span>
          {entry.location && (
            <span className="flex min-w-0 shrink items-center gap-0.5">
              <MapPin className="size-3 shrink-0" aria-hidden />
              <span className="truncate">{entry.location}</span>
            </span>
          )}
        </span>
      </span>
      {entry.recurring && <Repeat className="size-3.5 shrink-0 text-faint" aria-label="Se repite" />}
      <span
        className="flex size-8 shrink-0 items-center justify-center rounded-lg"
        style={{ backgroundColor: `color-mix(in srgb, ${entry.color} 14%, transparent)`, color: entry.color }}
        aria-hidden
      >
        <Icon className="size-4" />
      </span>
    </button>
  );
}
