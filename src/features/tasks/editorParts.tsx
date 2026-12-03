/** Secciones del editor de tareas: subtareas, enlaces y archivos adjuntos. */
import { useEffect, useMemo, useRef, useState, type ClipboardEvent, type KeyboardEvent, type ReactNode, type Ref } from 'react';
import { DndContext, closestCenter, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, arrayMove, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Download, ExternalLink, File as FileIcon, FileImage, FileText, GripVertical, Paperclip, Plus, X } from 'lucide-react';
import { Button, CheckCircle, IconButton, Input, ProgressBar, cx } from '@/components/ui';
import { fileGet } from '@/db/db';
import { saveFile } from '@/lib/exporters';
import { fmtBytes, uid } from '@/lib/format';
import { toast } from '@/state/ui';
import type { Attachment, ID, LinkRef, Subtask } from '@/types';
import { DND_INSTRUCTIONS, dndAnnouncements, useSortSensors, verticalOnly } from './TaskList';

/**
 * Los controles del kit reenvían sus props al elemento nativo (también `ref`,
 * que en React 19 es una prop más), pero sus tipos no la declaran.
 */
export function refProp<T>(ref: Ref<T> | undefined): object {
  return { ref };
}

/* ───────────── Sección ───────────── */

export function Section({ title, aside, hint, children }: { title: string; aside?: ReactNode; hint?: ReactNode; children: ReactNode }) {
  return (
    <section>
      <div className="mb-1.5 flex items-center justify-between gap-3">
        <h3 className="text-[13px] font-medium text-muted">{title}</h3>
        {aside && <span className="text-xs text-faint">{aside}</span>}
      </div>
      {children}
      {hint && <p className="mt-1.5 text-xs text-faint">{hint}</p>}
    </section>
  );
}

/* ───────────── Subtareas ───────────── */

function SubtaskItem({
  subtask,
  onToggle,
  onRename,
  onRemove,
  onEnter,
  inputRef,
}: {
  subtask: Subtask;
  onToggle: () => void;
  onRename: (title: string) => void;
  onRemove: () => void;
  onEnter: () => void;
  inputRef: (el: HTMLInputElement | null) => void;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: subtask.id });
  const name = subtask.title.trim() || 'subtarea sin título';
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cx('flex items-center gap-1.5 rounded-xl bg-surface-2 pr-1', isDragging && 'relative z-10 shadow-pop ring-1 ring-line')}
    >
      <button
        type="button"
        ref={setActivatorNodeRef}
        {...attributes}
        {...listeners}
        aria-label={`Reordenar: ${name}`}
        title="Arrastra para reordenar"
        className="flex h-10 w-7 shrink-0 cursor-grab touch-none items-center justify-center rounded-lg text-faint hover:text-ink active:cursor-grabbing"
      >
        <GripVertical className="size-4" />
      </button>
      <CheckCircle
        size="sm"
        checked={subtask.done}
        onChange={onToggle}
        color={subtask.done ? 'var(--ok)' : undefined}
        label={subtask.done ? `Desmarcar: ${name}` : `Marcar como hecha: ${name}`}
      />
      <input
        ref={inputRef}
        value={subtask.title}
        onChange={(e) => onRename(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            onEnter();
          } else if (e.key === 'Backspace' && subtask.title === '') {
            e.preventDefault();
            onRemove();
          }
        }}
        aria-label="Título de la subtarea"
        placeholder="Subtarea"
        maxLength={200}
        className={cx(
          'h-10 min-w-0 flex-1 bg-transparent px-1.5 text-sm placeholder:text-faint focus:outline-none',
          subtask.done ? 'text-muted line-through decoration-faint' : 'text-ink',
        )}
      />
      <IconButton label={`Quitar: ${name}`} size="sm" onClick={onRemove} className="text-faint">
        <X className="size-4" />
      </IconButton>
    </li>
  );
}

export function SubtasksEditor({ value, onChange }: { value: Subtask[]; onChange: (next: Subtask[], toggled?: boolean) => void }) {
  const [text, setText] = useState('');
  const addRef = useRef<HTMLInputElement>(null);
  const inputs = useRef(new Map<ID, HTMLInputElement>());
  const sensors = useSortSensors();
  const ids = useMemo(() => value.map((s) => s.id), [value]);
  const announcements = useMemo(() => {
    const names = new Map(value.map((s) => [s.id, s.title.trim() || 'Subtarea']));
    return dndAnnouncements((id) => names.get(id) ?? 'subtarea', value.length);
  }, [value]);
  const done = value.filter((s) => s.done).length;

  const add = (titles: string[]) => {
    const clean = titles.map((t) => t.replace(/^\s*(?:[-*•·]|\d+[.)])\s+/, '').trim()).filter(Boolean);
    if (clean.length === 0) return;
    onChange([...value, ...clean.map((title) => ({ id: uid(), title: title.slice(0, 200), done: false }))]);
    setText('');
  };

  const onPaste = (e: ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text');
    if (!/\r?\n/.test(pasted.trim())) return;
    // Pegar varias líneas crea una subtarea por línea.
    e.preventDefault();
    add(pasted.split(/\r?\n/));
  };

  const onAddKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      add([text]);
    }
  };

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const from = ids.indexOf(String(active.id));
    const to = ids.indexOf(String(over.id));
    if (from >= 0 && to >= 0) onChange(arrayMove(value, from, to));
  };

  const remove = (id: ID) => {
    const index = ids.indexOf(id);
    onChange(
      value.filter((s) => s.id !== id),
      true,
    );
    const neighbour = ids[index - 1] ?? ids[index + 1];
    const target = neighbour ? inputs.current.get(neighbour) : addRef.current;
    requestAnimationFrame(() => target?.focus());
  };

  return (
    <Section title="Subtareas" aside={value.length > 0 ? `${done} de ${value.length} hechas` : undefined}>
      {value.length > 0 && (
        <>
          <ProgressBar className="mb-2" value={done / value.length} height={5} color={done === value.length ? 'var(--ok)' : undefined} label="Progreso de las subtareas" />
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            modifiers={[verticalOnly]}
            onDragEnd={onDragEnd}
            accessibility={{ announcements, screenReaderInstructions: DND_INSTRUCTIONS }}
          >
            <SortableContext items={ids} strategy={verticalListSortingStrategy}>
              <ul className="mb-2 space-y-1.5">
                {value.map((s, i) => (
                  <SubtaskItem
                    key={s.id}
                    subtask={s}
                    inputRef={(el) => {
                      if (el) inputs.current.set(s.id, el);
                      else inputs.current.delete(s.id);
                    }}
                    onToggle={() =>
                      onChange(
                        value.map((x) => (x.id === s.id ? { ...x, done: !x.done } : x)),
                        true,
                      )
                    }
                    onRename={(title) => onChange(value.map((x) => (x.id === s.id ? { ...x, title } : x)))}
                    onRemove={() => remove(s.id)}
                    onEnter={() => {
                      const next = ids[i + 1];
                      (next ? inputs.current.get(next) : addRef.current)?.focus();
                    }}
                  />
                ))}
              </ul>
            </SortableContext>
          </DndContext>
        </>
      )}
      <div className="flex items-center gap-2">
        <Input
          {...refProp(addRef)}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onAddKey}
          onPaste={onPaste}
          placeholder={value.length ? 'Añadir otra subtarea…' : 'Divide la tarea en pasos…'}
          aria-label="Nueva subtarea"
          enterKeyHint="done"
          maxLength={200}
        />
        <Button variant="soft" icon={<Plus className="size-4" />} disabled={!text.trim()} onClick={() => add([text])} aria-label="Añadir subtarea" className="px-3">
          <span className="hidden sm:inline">Añadir</span>
        </Button>
      </div>
    </Section>
  );
}

/* ───────────── Enlaces ───────────── */

/**
 * Normaliza lo que escribe el usuario («moodle.centro.es/tarea» → «https://…»).
 * Devuelve null si no es una dirección web o de correo válida.
 */
export function normalizeUrl(raw: string): string | null {
  let s = raw.trim();
  if (!s || /\s/.test(s)) return null;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = `https://${s}`;
  try {
    const url = new URL(s);
    if (url.protocol === 'mailto:') return /^mailto:[^@\s]+@[^@\s]+\.[^@\s]+/i.test(s) ? url.href : null;
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    if (url.hostname !== 'localhost' && !/^[^.\s]+(\.[^.\s]+)+$/.test(url.hostname)) return null;
    return url.href;
  } catch {
    return null;
  }
}

export function linkLabel(link: Pick<LinkRef, 'label' | 'url'>): string {
  if (link.label.trim()) return link.label.trim();
  try {
    const url = new URL(link.url);
    return url.protocol === 'mailto:' ? url.pathname : url.hostname.replace(/^www\./, '');
  } catch {
    return link.url;
  }
}

export function LinksEditor({
  value,
  onChange,
  errors,
}: {
  value: LinkRef[];
  onChange: (next: LinkRef[]) => void;
  /** Ids de los enlaces cuya dirección no es válida (se marcan tras intentar guardar). */
  errors: Set<ID>;
}) {
  const lastRef = useRef<HTMLInputElement>(null);
  const focusNew = useRef(false);
  useEffect(() => {
    if (focusNew.current) {
      focusNew.current = false;
      lastRef.current?.focus();
    }
  }, [value.length]);
  const patch = (id: ID, p: Partial<LinkRef>) => onChange(value.map((l) => (l.id === id ? { ...l, ...p } : l)));
  const stopEnter = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') e.preventDefault();
  };

  return (
    <Section title="Enlaces">
      {value.length > 0 && (
        <ul className="mb-2 space-y-2">
          {value.map((l, i) => {
            const href = normalizeUrl(l.url);
            const bad = errors.has(l.id) && !href;
            return (
              <li key={l.id}>
                <div className="flex items-start gap-1.5">
                  <div className="grid min-w-0 flex-1 grid-cols-1 gap-1.5 sm:grid-cols-[1fr_1.5fr]">
                    <Input
                      value={l.label}
                      onChange={(e) => patch(l.id, { label: e.target.value })}
                      onKeyDown={stopEnter}
                      placeholder="Título (opcional)"
                      aria-label="Título del enlace"
                      maxLength={120}
                    />
                    <Input
                      {...refProp(i === value.length - 1 ? lastRef : undefined)}
                      value={l.url}
                      onChange={(e) => patch(l.id, { url: e.target.value })}
                      onKeyDown={stopEnter}
                      placeholder="https://…"
                      aria-label="Dirección del enlace"
                      inputMode="url"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      invalid={bad}
                      aria-invalid={bad || undefined}
                    />
                  </div>
                  {href ? (
                    <a
                      href={href}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Abrir ${linkLabel({ label: l.label, url: href })} en una pestaña nueva`}
                      title="Abrir en una pestaña nueva"
                      className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg text-muted transition hover:bg-surface-2 hover:text-ink"
                    >
                      <ExternalLink className="size-4" />
                    </a>
                  ) : (
                    <span className="inline-flex size-10 shrink-0 items-center justify-center text-faint opacity-40" aria-hidden>
                      <ExternalLink className="size-4" />
                    </span>
                  )}
                  <IconButton label="Quitar enlace" onClick={() => onChange(value.filter((x) => x.id !== l.id))} className="text-faint">
                    <X className="size-4" />
                  </IconButton>
                </div>
                {bad && (
                  <p role="alert" className="mt-1 text-xs text-danger">
                    {l.url.trim() ? 'Esta dirección no es válida. Ejemplo: https://aula.ejemplo.es/tarea' : 'Escribe la dirección o quita el enlace.'}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <Button
        size="sm"
        icon={<Plus className="size-3.5" />}
        onClick={() => {
          focusNew.current = true;
          onChange([...value, { id: uid(), label: '', url: '' }]);
        }}
      >
        Añadir enlace
      </Button>
    </Section>
  );
}

/* ───────────── Archivos adjuntos ───────────── */

export const MAX_FILE_BYTES = 15 * 1024 * 1024;

function AttachmentIcon({ mime }: { mime: string }) {
  if (mime.startsWith('image/')) return <FileImage className="size-4" />;
  if (mime.startsWith('text/') || mime === 'application/pdf' || mime.includes('document') || mime.includes('word')) return <FileText className="size-4" />;
  return <FileIcon className="size-4" />;
}

export function AttachmentsEditor({
  value,
  onChange,
  pending,
}: {
  value: Attachment[];
  onChange: (next: Attachment[]) => void;
  /** Archivos recién añadidos, aún sin guardar en el dispositivo. */
  pending: Map<ID, File>;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [missing, setMissing] = useState<Set<ID>>(new Set());
  const storedKey = value
    .filter((a) => !pending.has(a.id))
    .map((a) => a.id)
    .join(',');

  // Los adjuntos solo existen en el dispositivo donde se añadieron: comprobamos cuáles faltan aquí.
  useEffect(() => {
    let cancelled = false;
    const ids = storedKey ? storedKey.split(',') : [];
    void Promise.all(ids.map((id) => fileGet(id).then((f) => (f ? null : id)).catch(() => id))).then((res) => {
      if (!cancelled) setMissing(new Set(res.filter((id): id is string => id !== null)));
    });
    return () => {
      cancelled = true;
    };
  }, [storedKey]);

  const blobOf = async (a: Attachment): Promise<Blob | null> => {
    const local = pending.get(a.id);
    if (local) return local;
    try {
      return (await fileGet(a.id))?.blob ?? null;
    } catch {
      return null;
    }
  };

  const unavailable = () => toast('Este archivo no está disponible en este dispositivo: se adjuntó desde otro.', { type: 'warning' });

  const open = async (a: Attachment) => {
    const blob = await blobOf(a);
    if (!blob) return unavailable();
    const url = URL.createObjectURL(blob.type ? blob : new Blob([blob], { type: a.mime }));
    const link = document.createElement('a');
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 120_000);
  };

  const download = async (a: Attachment) => {
    const blob = await blobOf(a);
    if (!blob) return unavailable();
    try {
      await saveFile(a.name, blob, a.mime);
    } catch {
      toast('No se ha podido descargar el archivo.', { type: 'error' });
    }
  };

  const addFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const added: Attachment[] = [];
    const tooBig: string[] = [];
    for (const file of Array.from(files)) {
      if (file.size > MAX_FILE_BYTES) {
        tooBig.push(file.name);
        continue;
      }
      const id = uid();
      pending.set(id, file);
      added.push({ id, name: file.name || 'Archivo', mime: file.type || 'application/octet-stream', size: file.size });
    }
    if (added.length) onChange([...value, ...added]);
    if (tooBig.length) {
      toast(
        tooBig.length === 1
          ? `«${tooBig[0]}» supera el máximo de ${fmtBytes(MAX_FILE_BYTES)} por archivo.`
          : `${tooBig.length} archivos superan el máximo de ${fmtBytes(MAX_FILE_BYTES)} y no se han añadido.`,
        { type: 'error', duration: 5000 },
      );
    }
    if (inputRef.current) inputRef.current.value = '';
  };

  const remove = (a: Attachment) => {
    pending.delete(a.id);
    onChange(value.filter((x) => x.id !== a.id));
  };

  return (
    <Section
      title="Archivos adjuntos"
      aside={value.length > 0 ? fmtBytes(value.reduce((t, a) => t + a.size, 0)) : undefined}
      hint={`Los adjuntos se guardan solo en este dispositivo (no se sincronizan) y se incluyen en la copia de seguridad. Máximo ${fmtBytes(MAX_FILE_BYTES)} por archivo.`}
    >
      {value.length > 0 && (
        <ul className="mb-2 space-y-1.5">
          {value.map((a) => {
            const gone = missing.has(a.id) && !pending.has(a.id);
            return (
              <li key={a.id} className="flex items-center gap-1 rounded-xl bg-surface-2 py-1 pl-3 pr-1">
                <span className="shrink-0 text-muted">
                  <AttachmentIcon mime={a.mime} />
                </span>
                <button
                  type="button"
                  onClick={() => void open(a)}
                  disabled={gone}
                  title={gone ? undefined : 'Abrir'}
                  className="min-w-0 flex-1 px-1.5 py-1 text-left disabled:cursor-default"
                >
                  <span className={cx('block truncate text-sm', gone ? 'text-muted' : 'text-ink underline-offset-2 hover:underline')}>{a.name}</span>
                  <span className={cx('block truncate text-xs', gone ? 'text-warn' : 'text-faint')}>
                    {gone ? 'Archivo no disponible en este dispositivo' : fmtBytes(a.size)}
                    {pending.has(a.id) && ' · se guardará al guardar la tarea'}
                  </span>
                </button>
                {!gone && (
                  <IconButton label={`Descargar ${a.name}`} onClick={() => void download(a)} className="text-muted">
                    <Download className="size-4" />
                  </IconButton>
                )}
                <IconButton label={`Quitar ${a.name}`} onClick={() => remove(a)} className="text-faint">
                  <X className="size-4" />
                </IconButton>
              </li>
            );
          })}
        </ul>
      )}
      <input ref={inputRef} type="file" multiple className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => addFiles(e.target.files)} />
      <Button size="sm" icon={<Paperclip className="size-3.5" />} onClick={() => inputRef.current?.click()}>
        Adjuntar archivo
      </Button>
    </Section>
  );
}
