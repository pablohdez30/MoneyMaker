/** Textos y colores de los valores enumerados (prioridades, estados…). */
import type { Priority, SessionKind, Subject, TaskKind, TaskStatus, TopicStatus } from '@/types';

export const PRIORITIES: { id: Priority; label: string; color: string; rank: number }[] = [
  { id: 'urgent', label: 'Urgente', color: '#e5484d', rank: 0 },
  { id: 'high', label: 'Alta', color: '#e8590c', rank: 1 },
  { id: 'medium', label: 'Media', color: '#3b82f6', rank: 2 },
  { id: 'low', label: 'Baja', color: '#8b8d98', rank: 3 },
];

export function priorityInfo(p: Priority) {
  return PRIORITIES.find((x) => x.id === p) ?? PRIORITIES[2];
}

export const TASK_STATUSES: { id: TaskStatus; label: string }[] = [
  { id: 'pending', label: 'Pendiente' },
  { id: 'in_progress', label: 'En proceso' },
  { id: 'done', label: 'Completada' },
];

export function taskStatusLabel(s: TaskStatus): string {
  return TASK_STATUSES.find((x) => x.id === s)?.label ?? s;
}

export const TASK_KINDS: { id: TaskKind; label: string }[] = [
  { id: 'task', label: 'Tarea' },
  { id: 'assignment', label: 'Trabajo' },
  { id: 'delivery', label: 'Entrega' },
];

export function taskKindLabel(k: TaskKind): string {
  return TASK_KINDS.find((x) => x.id === k)?.label ?? k;
}

export const TOPIC_STATUSES: { id: TopicStatus; label: string; color: string; weight: number }[] = [
  { id: 'not_started', label: 'No empezado', color: '#8b8d98', weight: 0 },
  { id: 'in_progress', label: 'En estudio', color: '#3b82f6', weight: 0.5 },
  { id: 'studied', label: 'Estudiado', color: '#2f9e6b', weight: 1 },
  { id: 'needs_review', label: 'Pendiente de repasar', color: '#d9a000', weight: 0.75 },
  { id: 'mastered', label: 'Dominado', color: '#8e4ec6', weight: 1 },
];

export function topicStatusInfo(s: TopicStatus) {
  return TOPIC_STATUSES.find((x) => x.id === s) ?? TOPIC_STATUSES[0];
}

/** Progreso del temario de 0 a 1 (un tema «en estudio» cuenta la mitad). */
export function syllabusProgress(subject: Pick<Subject, 'topics'>): number {
  if (subject.topics.length === 0) return 0;
  const total = subject.topics.reduce((t, topic) => t + topicStatusInfo(topic.status).weight, 0);
  return total / subject.topics.length;
}

export const SESSION_KINDS: { id: SessionKind; label: string }[] = [
  { id: 'study', label: 'Estudio' },
  { id: 'review', label: 'Repaso' },
  { id: 'practice', label: 'Ejercicios' },
  { id: 'mock', label: 'Simulacro' },
  { id: 'final_review', label: 'Repaso general' },
  { id: 'task', label: 'Tarea' },
  { id: 'free', label: 'Estudio libre' },
];

export function sessionKindLabel(k: SessionKind): string {
  return SESSION_KINDS.find((x) => x.id === k)?.label ?? k;
}

export const DIFFICULTY_LABELS = ['Muy fácil', 'Fácil', 'Media', 'Difícil', 'Muy difícil'];
