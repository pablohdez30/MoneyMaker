import { Modal } from '@/components/ui';
import type { EditorProps } from '@/state/ui';

export function ExamEditor({ onClose }: EditorProps<'exam'>) {
  return (
    <Modal open onClose={onClose} title="ExamEditor">
      Pendiente
    </Modal>
  );
}
