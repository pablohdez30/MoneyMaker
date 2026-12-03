import { useEffect, useMemo, useRef, useState } from 'react';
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
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { BookOpenCheck, Check, ChevronDown, Clock, GripVertical, ListPlus, Plus, Trash2 } from 'lucide-react';
import {
  Button,
  Card,
  EmptyState,
  Field,
  IconButton,
  Input,
  Modal,
  NumberInput,
  Popover,
  ProgressBar,
  Textarea,
  cx,
} from '@/components/ui';
import { fmtDuration } from '@/lib/dates';
import { pluralize } from '@/lib/format';
import { TOPIC_STATUSES, syllabusProgress, topicStatusInfo } from '@/lib/labels';
import { saveSubject, setTopicStatus } from '@/state/actions';
import { newTopic } from '@/state/defaults';
import { getData, useData } from '@/state/store';
import { confirmDialog, toast } from '@/state/ui';
import type { ID, Subject, Topic, TopicStatus } from '@/types';

const NEW_TOPIC_INPUT = 'new-topic-name';

/** Guarda un cambio en los temas partiendo siempre de la versión más reciente. */
function updateTopics(subjectId: ID, change: (topics: Topic[]) => Topic[]): void {
  const current = getData().subjects.find((s) => s.id === subjectId);
  if (!current) return;
  const topics = change(current.topics);
  if (topics !== current.topics) saveSubject({ ...current, topics });
}

/** Convierte un texto pegado (una línea por tema) en nombres de temas. */
function parseTopicLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*(?:[-•*·–—▪◦]|\[\s?\])\s+/, '').trim().slice(0, 200))
    .filter((line) => line !== '');
}

export function TopicsTab({ subject }: { subject: Subject }) {
  const exams = useData((s) => s.exams);
  const [name, setName] = useState('');
  const [bulkOpen, setBulkOpen] = useState(false);
  const [expanded, setExpanded] = useState<ID | null>(null);

  const topics = subject.topics;
  const progress = syllabusProgress(subject);
  const counts = useMemo(() => {
    const map = new Map<TopicStatus, number>();
    for (const t of topics) map.set(t.status, (map.get(t.status) ?? 0) + 1);
    return map;
  }, [topics]);
  const totalMin = topics.reduce((t, x) => t + (x.estMin ?? subject.defaultTopicMin), 0);
  const leftMin = topics
    .filter((t) => t.status === 'not_started' || t.status === 'in_progress')
    .reduce((t, x) => t + (x.estMin ?? subject.defaultTopicMin) * (x.status === 'in_progress' ? 0.5 : 1), 0);

  const sensors = useSensors(
    // Ratón y dedo por separado: el tirador tiene `touch-none`, así que basta con mover unos píxeles.
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const add = () => {
    const clean = name.trim().slice(0, 200);
    if (!clean) return;
    updateTopics(subject.id, (list) => [...list, newTopic(clean)]);
    setName('');
    document.getElementById(NEW_TOPIC_INPUT)?.focus();
  };

  const onDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    updateTopics(subject.id, (list) => {
      const from = list.findIndex((t) => t.id === active.id);
      const to = list.findIndex((t) => t.id === over.id);
      return from < 0 || to < 0 ? list : arrayMove(list, from, to);
    });
  };

  const remove = async (topic: Topic) => {
    const inExams = exams.filter((e) => e.subjectId === subject.id && e.topicIds.includes(topic.id)).length;
    const ok = await confirmDialog({
      title: `¿Eliminar «${topic.name}»?`,
      message:
        inExams > 0
          ? `Este tema entra en ${inExams === 1 ? '1 examen' : `${inExams} exámenes`}: dejará de contar en ellos y en el plan de estudio.`
          : 'Se quitará del temario y del plan de estudio.',
      confirmLabel: 'Eliminar',
      danger: true,
    });
    if (!ok) return;
    updateTopics(subject.id, (list) => list.filter((t) => t.id !== topic.id));
    if (expanded === topic.id) setExpanded(null);
    toast('Tema eliminado', { type: 'success' });
  };

  return (
    <div className="space-y-4">
      {/* Progreso */}
      <Card>
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-wide text-faint">Progreso del temario</p>
            <p className="tabular text-2xl font-bold text-ink">
              {Math.round(progress * 100)} %
              <span className="ml-2 text-sm font-normal text-muted">{pluralize(topics.length, 'tema', 'temas')}</span>
            </p>
          </div>
          {topics.length > 0 && (
            <p className="flex items-center gap-1.5 text-xs text-muted">
              <Clock className="size-3.5" aria-hidden />
              {leftMin >= 5 ? `Quedan unas ${fmtDuration(Math.round(leftMin / 5) * 5)} de estudio` : 'Todo estudiado'}
              <span className="text-faint">· {fmtDuration(totalMin)} en total</span>
            </p>
          )}
        </div>
        <ProgressBar value={progress} color={subject.color} className="mt-3" height={8} label="Progreso del temario" />
        {topics.length > 0 && (
          <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5">
            {TOPIC_STATUSES.map((st) => (
              <li key={st.id} className="flex items-center gap-1.5 text-xs text-muted">
                <span className="size-2 rounded-full" style={{ backgroundColor: st.color }} aria-hidden />
                {st.label}
                <span className="tabular font-semibold text-ink">{counts.get(st.id) ?? 0}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {/* Añadir */}
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <Input
          id={NEW_TOPIC_INPUT}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Nuevo tema…"
          aria-label="Nombre del nuevo tema"
          maxLength={200}
          autoComplete="off"
          enterKeyHint="done"
        />
        <Button type="submit" variant="primary" icon={<Plus className="size-4" />} disabled={name.trim() === ''}>
          Añadir
        </Button>
        <Button icon={<ListPlus className="size-4" />} onClick={() => setBulkOpen(true)} aria-label="Añadir varios temas">
          <span className="hidden sm:inline">Añadir varios</span>
        </Button>
      </form>

      {/* Lista */}
      {topics.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-line-strong bg-surface">
          <EmptyState
            icon={<BookOpenCheck />}
            title="Todavía no hay temas"
            description="Añade el temario para seguir tu progreso tema a tema. El planificador reparte el estudio de cada examen entre los temas que entran."
            action={
              <Button variant="soft" icon={<ListPlus className="size-4" />} onClick={() => setBulkOpen(true)}>
                Pegar una lista de temas
              </Button>
            }
          />
        </div>
      ) : (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext items={topics.map((t) => t.id)} strategy={verticalListSortingStrategy}>
            <ol className="overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
              {topics.map((topic, index) => (
                <TopicRow
                  key={topic.id}
                  subject={subject}
                  topic={topic}
                  index={index}
                  sortable={topics.length > 1}
                  expanded={expanded === topic.id}
                  onToggle={() => setExpanded((id) => (id === topic.id ? null : topic.id))}
                  onDelete={() => void remove(topic)}
                />
              ))}
            </ol>
          </SortableContext>
        </DndContext>
      )}

      <DefaultTime subject={subject} />

      {bulkOpen && <BulkAddModal subject={subject} onClose={() => setBulkOpen(false)} />}
    </div>
  );
}

/* ───────────── Fila de tema ───────────── */

function TopicRow({
  subject,
  topic,
  index,
  sortable,
  expanded,
  onToggle,
  onDelete,
}: {
  subject: Subject;
  topic: Topic;
  index: number;
  sortable: boolean;
  expanded: boolean;
  onToggle: () => void;
  onDelete: () => void;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: topic.id,
    disabled: !sortable,
  });
  const est = topic.estMin ?? subject.defaultTopicMin;

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cx('border-b border-line bg-surface last:border-b-0', isDragging && 'relative z-10 shadow-pop')}
    >
      <div className="flex items-center gap-1 py-1.5 pl-1 pr-1.5 sm:gap-2 sm:pr-2.5">
        <button
          type="button"
          ref={setActivatorNodeRef}
          aria-label={`Reordenar ${topic.name}`}
          title="Arrastra para reordenar"
          disabled={!sortable}
          className="flex size-10 shrink-0 cursor-grab touch-none items-center justify-center rounded-lg text-faint transition hover:bg-surface-2 hover:text-ink active:cursor-grabbing disabled:cursor-default disabled:opacity-30"
          {...attributes}
          {...listeners}
        >
          <GripVertical className="size-4" />
        </button>
        <div className="flex min-w-0 flex-1 flex-col gap-1 py-1 sm:flex-row sm:items-center sm:gap-3">
          <button type="button" onClick={onToggle} aria-expanded={expanded} className="flex min-w-0 flex-1 items-baseline gap-2 text-left">
            <span className="tabular w-5 shrink-0 text-right text-xs text-faint">{index + 1}.</span>
            <span className={cx('min-w-0 text-sm font-medium text-ink', expanded ? 'break-words' : 'line-clamp-2 sm:truncate')}>
              {topic.name}
            </span>
          </button>
          <div className="flex shrink-0 items-center gap-2 pl-7 sm:pl-0">
            <StatusPicker status={topic.status} onChange={(status) => setTopicStatus(subject.id, topic.id, status)} name={topic.name} />
            <span
              className={cx(
                'tabular whitespace-nowrap text-xs sm:w-[4.75rem] sm:text-right',
                topic.estMin === null ? 'text-faint' : 'font-medium text-muted',
              )}
              title={topic.estMin === null ? 'Tiempo por defecto de la asignatura' : 'Tiempo propio de este tema'}
            >
              {fmtDuration(est)}
            </span>
          </div>
        </div>
        <IconButton label={expanded ? 'Cerrar detalles' : 'Editar tema'} onClick={onToggle} aria-expanded={expanded}>
          <ChevronDown className={cx('size-4 transition-transform', expanded && 'rotate-180')} />
        </IconButton>
      </div>
      {expanded && <TopicDetails subject={subject} topic={topic} onDelete={onDelete} />}
    </li>
  );
}

/* ───────────── Selector de estado ───────────── */

function StatusPicker({ status, onChange, name }: { status: TopicStatus; onChange: (s: TopicStatus) => void; name: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  const info = topicStatusInfo(status);
  return (
    <>
      <button
        ref={ref}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Estado de ${name}: ${info.label}. Cambiar`}
        onClick={() => setOpen((o) => !o)}
        className="inline-flex h-8 max-w-full items-center gap-1.5 rounded-lg px-2 text-xs font-medium transition hover:brightness-95"
        style={{ backgroundColor: `color-mix(in srgb, ${info.color} 14%, transparent)`, color: info.color }}
      >
        <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: info.color }} aria-hidden />
        <span className="truncate">{info.label}</span>
        <ChevronDown className="size-3 shrink-0 opacity-70" aria-hidden />
      </button>
      <Popover anchor={ref} open={open} onClose={() => setOpen(false)} align="end" className="min-w-56 p-1">
        <ul role="listbox" aria-label="Estado del tema">
          {TOPIC_STATUSES.map((st) => {
            const active = st.id === status;
            return (
              <li key={st.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={active}
                  onClick={() => {
                    setOpen(false);
                    if (!active) onChange(st.id);
                  }}
                  className={cx(
                    'flex min-h-10 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-sm text-ink transition hover:bg-surface-2',
                    active && 'bg-surface-2 font-medium',
                  )}
                >
                  <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: st.color }} aria-hidden />
                  <span className="flex-1">{st.label}</span>
                  {active && <Check className="size-4 text-muted" aria-hidden />}
                </button>
              </li>
            );
          })}
        </ul>
      </Popover>
    </>
  );
}

/* ───────────── Detalles editables de un tema ───────────── */

function TopicDetails({ subject, topic, onDelete }: { subject: Subject; topic: Topic; onDelete: () => void }) {
  const [name, setName] = useState(topic.name);
  const [estMin, setEstMin] = useState<number | null>(topic.estMin);
  const [notes, setNotes] = useState(topic.notes);
  const latest = useRef({ name, estMin, notes });
  latest.current = { name, estMin, notes };

  const estValid = estMin === null || (estMin >= 5 && estMin <= 1000);

  /** Guarda lo que haya cambiado (se llama al salir de cada campo y al cerrar). */
  const commitDraft = () => {
    const d = latest.current;
    const cleanName = d.name.trim().slice(0, 200);
    const validEst = d.estMin === null || (d.estMin >= 5 && d.estMin <= 1000);
    updateTopics(subject.id, (list) => {
      const current = list.find((t) => t.id === topic.id);
      if (!current) return list;
      const next: Topic = {
        ...current,
        name: cleanName || current.name,
        estMin: validEst ? d.estMin : current.estMin,
        notes: d.notes.trim(),
      };
      if (next.name === current.name && next.estMin === current.estMin && next.notes === current.notes) return list;
      return list.map((t) => (t.id === topic.id ? next : t));
    });
    if (!cleanName) setName(topic.name);
  };

  // Al plegar el tema se guarda lo que estuviera a medio escribir.
  useEffect(() => () => commitDraft(), []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="animate-fade-in space-y-3 border-t border-line bg-surface-2/50 px-4 py-3.5 sm:pl-14">
      <div className="grid gap-3 sm:grid-cols-[1fr_11rem]">
        <Field label="Nombre" htmlFor={`topic-name-${topic.id}`}>
          <Input
            id={`topic-name-${topic.id}`}
            value={name}
            onChange={(e) => setName(e.target.value)}
            onBlur={commitDraft}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur();
            }}
            maxLength={200}
            autoComplete="off"
          />
        </Field>
        <Field
          label="Tiempo estimado"
          error={estValid ? null : 'Entre 5 y 1000 minutos.'}
          hint={`Vacío = ${fmtDuration(subject.defaultTopicMin)} (por defecto).`}
          htmlFor={`topic-est-${topic.id}`}
        >
          <div onBlur={commitDraft}>
            <NumberInput
              id={`topic-est-${topic.id}`}
              value={estMin}
              onChange={setEstMin}
              min={5}
              max={1000}
              decimals={0}
              suffix="min"
              placeholder={String(subject.defaultTopicMin)}
            />
          </div>
        </Field>
      </div>
      <Field label="Notas del tema" htmlFor={`topic-notes-${topic.id}`}>
        <Textarea
          id={`topic-notes-${topic.id}`}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          onBlur={commitDraft}
          rows={2}
          maxLength={2000}
          placeholder="Páginas del libro, dudas, apartados que más cuestan…"
        />
      </Field>
      <div className="flex justify-end">
        <Button variant="danger" size="sm" className="h-10 sm:h-8" icon={<Trash2 className="size-3.5" />} onClick={onDelete}>
          Eliminar tema
        </Button>
      </div>
    </div>
  );
}

/* ───────────── Tiempo por defecto ───────────── */

function DefaultTime({ subject }: { subject: Subject }) {
  const [value, setValue] = useState<number | null>(subject.defaultTopicMin);
  const valid = value !== null && value >= 10 && value <= 600;
  const pending = useRef(value);
  pending.current = value;

  useEffect(() => {
    setValue(subject.defaultTopicMin);
  }, [subject.defaultTopicMin]);

  const commitValue = () => {
    const v = pending.current;
    if (v === null || v < 10 || v > 600) {
      setValue(subject.defaultTopicMin);
      return;
    }
    const current = getData().subjects.find((s) => s.id === subject.id);
    if (current && current.defaultTopicMin !== v) saveSubject({ ...current, defaultTopicMin: v });
  };

  return (
    <Card className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <p className="text-sm font-medium text-ink">Tiempo por tema por defecto</p>
        <p className="mt-0.5 text-xs text-muted">
          Se usa en los temas sin tiempo propio. El planificador lo ajusta según tu ritmo y la dificultad.
        </p>
      </div>
      <div className="w-full shrink-0 sm:w-32" onBlur={commitValue}>
        <NumberInput
          aria-label="Minutos por tema por defecto"
          value={value}
          onChange={setValue}
          min={10}
          max={600}
          decimals={0}
          suffix="min"
          invalid={!valid}
        />
        {!valid && <p className="mt-1 text-xs text-danger">Entre 10 y 600 minutos.</p>}
      </div>
    </Card>
  );
}

/* ───────────── Añadir varios ───────────── */

function BulkAddModal({ subject, onClose }: { subject: Subject; onClose: () => void }) {
  const [text, setText] = useState('');
  const parsed = useMemo(() => {
    const existing = new Set(subject.topics.map((t) => t.name.trim().toLocaleLowerCase('es')));
    const seen = new Set<string>();
    const fresh: string[] = [];
    let repeated = 0;
    for (const line of parseTopicLines(text)) {
      const key = line.toLocaleLowerCase('es');
      if (existing.has(key) || seen.has(key)) {
        repeated += 1;
        continue;
      }
      seen.add(key);
      fresh.push(line);
    }
    return { fresh, repeated };
  }, [text, subject.topics]);

  const save = () => {
    if (parsed.fresh.length === 0) return;
    updateTopics(subject.id, (list) => [...list, ...parsed.fresh.map((n) => newTopic(n))]);
    toast(parsed.fresh.length === 1 ? '1 tema añadido' : `${parsed.fresh.length} temas añadidos`, { type: 'success' });
    onClose();
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Añadir varios temas"
      subtitle={subject.name}
      confirmClose={text.trim() !== ''}
      footer={
        <>
          <p className="mr-auto text-xs text-muted" aria-live="polite">
            {parsed.fresh.length === 0
              ? 'Escribe o pega un tema por línea.'
              : `Se añadirán ${pluralize(parsed.fresh.length, 'tema', 'temas')}.`}
            {parsed.repeated > 0 && ` ${parsed.repeated === 1 ? '1 repetido se omite' : `${parsed.repeated} repetidos se omiten`}.`}
          </p>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" onClick={save} disabled={parsed.fresh.length === 0}>
            Añadir
          </Button>
        </>
      }
    >
      <Field label="Un tema por línea" hint="Puedes pegar el índice del libro o la lista que te haya dado el profesor." htmlFor="bulk-topics">
        <Textarea
          id="bulk-topics"
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={9}
          autoFocus
          placeholder={'Tema 1. Matrices\nTema 2. Determinantes\nTema 3. Sistemas de ecuaciones'}
        />
      </Field>
    </Modal>
  );
}
