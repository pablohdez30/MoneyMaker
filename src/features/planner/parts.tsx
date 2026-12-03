/** Piezas de interfaz compartidas por las pestañas del planificador. */
import { useState, type ReactNode } from 'react';
import {
  BookOpen,
  Check,
  CircleSlash,
  ClipboardCheck,
  Clock,
  Ellipsis,
  Flag,
  ListTodo,
  Lock,
  LockOpen,
  Pencil,
  PencilLine,
  Play,
  RotateCcw,
  Trash2,
  Undo2,
} from 'lucide-react';
import { Badge, Button, CheckCircle, IconButton, Menu, Modal, NumberInput, Select, cx, type MenuItem } from '@/components/ui';
import { capitalize, fmtDuration, friendlyDate } from '@/lib/dates';
import { sessionKindLabel } from '@/lib/labels';
import type { GoalReport } from '@/lib/planner';
import { deleteSession, saveSession, setSessionStatus } from '@/state/actions';
import { useSubject } from '@/state/selectors';
import { useTimer } from '@/state/timer';
import { confirmDialog, openEditor, toast } from '@/state/ui';
import type { SessionKind, StudySession } from '@/types';
import { REPORT_STATUS, afterProgressChange, doneMinutes, sessionTimeLabel, startTimerOnSession } from './planUtils';

/* ───────────── Duraciones ───────────── */

/** Desplegable de duraciones («45 min», «1 h 30 min»…). */
export function DurationSelect({
  value,
  onChange,
  min = 0,
  max = 600,
  step = 15,
  zeroLabel,
  id,
  className,
  ariaLabel,
  disabled,
}: {
  value: number;
  onChange: (minutes: number) => void;
  min?: number;
  max?: number;
  step?: number;
  zeroLabel?: string;
  id?: string;
  className?: string;
  ariaLabel?: string;
  disabled?: boolean;
}) {
  const options: number[] = [];
  for (let m = min; m <= max; m += step) options.push(m);
  if (!options.includes(value)) {
    options.push(value);
    options.sort((a, b) => a - b);
  }
  return (
    <Select
      id={id}
      className={className}
      aria-label={ariaLabel}
      disabled={disabled}
      value={String(value)}
      onChange={(e) => onChange(Number(e.target.value))}
    >
      {options.map((m) => (
        <option key={m} value={m}>
          {m === 0 && zeroLabel ? zeroLabel : fmtDuration(m)}
        </option>
      ))}
    </Select>
  );
}

/* ───────────── Etiquetas ───────────── */

const KIND_ICON: Record<SessionKind, ReactNode> = {
  study: <BookOpen className="size-3" />,
  review: <RotateCcw className="size-3" />,
  practice: <PencilLine className="size-3" />,
  mock: <ClipboardCheck className="size-3" />,
  final_review: <Flag className="size-3" />,
  task: <ListTodo className="size-3" />,
  free: <Clock className="size-3" />,
};

export function KindBadge({ kind }: { kind: SessionKind }) {
  return (
    <Badge>
      {KIND_ICON[kind]}
      {sessionKindLabel(kind)}
    </Badge>
  );
}

export function ReportBadge({ status }: { status: GoalReport['status'] }) {
  const info = REPORT_STATUS[status];
  return <Badge tone={info.tone}>{info.label}</Badge>;
}

/* ───────────── «No la terminé» ───────────── */

export function PartialDialog({ session, onClose }: { session: StudySession; onClose: () => void }) {
  const [minutes, setMinutes] = useState<number | null>(session.doneMin > 0 ? session.doneMin : 0);
  const max = session.durationMin;
  const value = Math.max(0, Math.min(max, Math.round(minutes ?? 0)));
  const save = () => {
    setSessionStatus(session.id, 'skipped', value);
    onClose();
    afterProgressChange(
      value > 0 ? `Guardados ${fmtDuration(value)} de «${session.title || 'la sesión'}».` : 'Sesión marcada como no hecha.',
    );
  };
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title="No la terminé"
      subtitle={session.title || 'Sesión de estudio'}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" onClick={save}>
            Guardar
          </Button>
        </>
      }
    >
      <p className="text-sm text-muted">
        ¿Cuánto llegaste a estudiar? Lo que hiciste se conserva y el resto se vuelve a repartir al reorganizar el plan.
      </p>
      <div className="mt-4 flex items-center gap-2">
        <NumberInput
          className="w-28"
          aria-label="Minutos hechos"
          value={minutes}
          onChange={setMinutes}
          min={0}
          max={max}
          decimals={0}
          suffix="min"
          autoFocus
        />
        <span className="text-sm text-muted">de {fmtDuration(max)}</span>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {[
          { label: 'Nada', value: 0 },
          { label: 'La mitad', value: Math.round(max / 2 / 5) * 5 },
          { label: 'Casi toda', value: Math.max(0, Math.round((max * 0.8) / 5) * 5) },
        ].map((opt) => (
          <button
            key={opt.label}
            type="button"
            onClick={() => setMinutes(opt.value)}
            className={cx(
              'h-9 rounded-lg px-3 text-[13px] font-medium transition',
              value === opt.value ? 'bg-accent/10 text-accent' : 'bg-surface-2 text-muted hover:text-ink',
            )}
          >
            {opt.label}
          </button>
        ))}
      </div>
    </Modal>
  );
}

/* ───────────── Fila de sesión ───────────── */

export function SessionRow({
  session,
  showDate,
  onTimerStarted,
}: {
  session: StudySession;
  /** Muestra la fecha (para listas que mezclan días). */
  showDate?: boolean;
  /** Se llama cuando se ha puesto en marcha el temporizador sobre esta sesión. */
  onTimerStarted?: () => void;
}) {
  const subject = useSubject(session.subjectId);
  const timing = useTimer((s) => s.status !== 'idle' && s.sessionId === session.id);
  const [partial, setPartial] = useState(false);

  const done = session.status === 'done';
  const skipped = session.status === 'skipped';
  const color = subject?.color ?? 'var(--border-strong)';
  const time = sessionTimeLabel(session);
  const title = session.title || `${sessionKindLabel(session.kind)}${subject ? ` · ${subject.name}` : ''}`;
  const fixed = session.locked || !session.auto;

  const markDone = () => {
    setSessionStatus(session.id, 'done');
    toast(`Sesión completada: ${fmtDuration(Math.max(session.durationMin, session.doneMin))} registrados.`, {
      type: 'success',
      action: { label: 'Deshacer', onClick: () => setSessionStatus(session.id, 'planned') },
    });
  };
  const undo = () => setSessionStatus(session.id, 'planned');
  const startTimer = async () => {
    if (await startTimerOnSession(session)) onTimerStarted?.();
  };
  const remove = async () => {
    const ok = await confirmDialog({
      title: '¿Eliminar esta sesión?',
      message: done ? 'También se borrará el tiempo de estudio que registró.' : undefined,
      confirmLabel: 'Eliminar',
      danger: true,
    });
    if (!ok) return;
    deleteSession(session.id);
    toast('Sesión eliminada.');
  };

  const items: MenuItem[] = [];
  if (!done) items.push({ label: 'Marcar como hecha', icon: <Check />, onClick: markDone });
  if (done || skipped) items.push({ label: 'Volver a pendiente', icon: <Undo2 />, onClick: undo });
  if (!done) {
    items.push({
      label: skipped ? 'Cambiar minutos hechos…' : 'No la terminé…',
      icon: <CircleSlash />,
      onClick: () => setPartial(true),
    });
    items.push({ label: 'Iniciar temporizador', icon: <Play />, onClick: () => void startTimer() });
  }
  if (session.auto && session.status === 'planned') {
    items.push({
      label: session.locked ? 'Soltar (el plan puede moverla)' : 'Fijar (el plan no la moverá)',
      icon: session.locked ? <LockOpen /> : <Lock />,
      onClick: () => {
        saveSession({ ...session, locked: !session.locked });
        toast(session.locked ? 'Sesión liberada: el plan podrá moverla.' : 'Sesión fijada: el plan la respetará.');
      },
    });
  }
  items.push({ label: 'Editar', icon: <Pencil />, onClick: () => openEditor({ kind: 'session', id: session.id }), separator: true });
  items.push({ label: 'Eliminar', icon: <Trash2 />, onClick: () => void remove(), danger: true });

  return (
    <li className="group relative flex min-h-14 items-center gap-3 py-2 pl-3 pr-1">
      <span className="absolute inset-y-2 left-0 w-1 rounded-full" style={{ backgroundColor: color }} aria-hidden />
      <CheckCircle
        checked={done}
        onChange={(next) => (next ? markDone() : undo())}
        color={subject?.color}
        label={done ? `Desmarcar «${title}»` : `Marcar «${title}» como hecha`}
      />
      <button
        type="button"
        onClick={() => openEditor({ kind: 'session', id: session.id })}
        className="min-w-0 flex-1 rounded-lg py-1 text-left"
      >
        <span className={cx('line-clamp-2 text-sm font-medium sm:line-clamp-1', done ? 'text-muted line-through decoration-faint' : 'text-ink')}>
          {title}
        </span>
        <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
          <span className="tabular whitespace-nowrap">
            {showDate && `${capitalize(friendlyDate(session.date))} · `}
            {time ? `${time} · ` : ''}
            {fmtDuration(session.durationMin)}
          </span>
          <KindBadge kind={session.kind} />
          {subject && (
            <span className="inline-flex min-w-0 max-w-[11rem] items-center gap-1.5">
              <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: subject.color }} aria-hidden />
              <span className="truncate">{subject.name}</span>
            </span>
          )}
          {skipped && (
            <Badge tone="warn">
              {session.doneMin > 0 ? `A medias · ${fmtDuration(doneMinutes(session))}` : 'No hecha'}
            </Badge>
          )}
          {session.status === 'planned' && session.doneMin > 0 && (
            <Badge tone="accent">Llevas {fmtDuration(session.doneMin)}</Badge>
          )}
          {timing && <Badge tone="accent">Temporizador en marcha</Badge>}
          {fixed && session.status === 'planned' && (
            <span
              className="inline-flex items-center text-faint"
              title={session.auto ? 'Fijada: el plan no la mueve' : 'Añadida a mano: el plan la respeta'}
            >
              <Lock className="size-3" aria-label={session.auto ? 'Fijada' : 'Añadida a mano'} />
            </span>
          )}
        </span>
      </button>
      {!done && (
        <IconButton label="Iniciar temporizador" onClick={() => void startTimer()} className="-mr-1.5">
          <Play className="size-4" />
        </IconButton>
      )}
      <Menu items={items}>
        {(props) => (
          <IconButton label="Más acciones" {...props}>
            <Ellipsis className="size-5" />
          </IconButton>
        )}
      </Menu>
      {partial && <PartialDialog session={session} onClose={() => setPartial(false)} />}
    </li>
  );
}
