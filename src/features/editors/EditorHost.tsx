import { closeEditor, useUI } from '@/state/ui';
import { TaskEditor } from '@/features/tasks/TaskEditor';
import { EventEditor } from '@/features/calendar/EventEditor';
import { ExamEditor } from '@/features/calendar/ExamEditor';
import { SessionEditor } from '@/features/planner/SessionEditor';
import { LogEditor } from '@/features/planner/LogEditor';
import { GradeEditor } from '@/features/grades/GradeEditor';
import { SubjectEditor } from '@/features/subjects/SubjectEditor';

/**
 * Muestra el editor solicitado con `openEditor(...)` desde cualquier pantalla.
 * La `key` garantiza que cada apertura empieza con un formulario limpio.
 */
export function EditorHost() {
  const request = useUI((s) => s.editor);
  if (!request) return null;
  const key = `${request.kind}:${'id' in request ? (request.id ?? 'new') : 'new'}`;
  switch (request.kind) {
    case 'task':
      return <TaskEditor key={key} request={request} onClose={closeEditor} />;
    case 'event':
      return <EventEditor key={key} request={request} onClose={closeEditor} />;
    case 'exam':
      return <ExamEditor key={key} request={request} onClose={closeEditor} />;
    case 'session':
      return <SessionEditor key={key} request={request} onClose={closeEditor} />;
    case 'log':
      return <LogEditor key={key} request={request} onClose={closeEditor} />;
    case 'grade':
      return <GradeEditor key={key} request={request} onClose={closeEditor} />;
    case 'subject':
      return <SubjectEditor key={key} request={request} onClose={closeEditor} />;
    default:
      return null;
  }
}
