import { Modal } from '@/components/ui';
import type { EditorProps } from '@/state/ui';

export function GradeEditor({ onClose }: EditorProps<'grade'>) {
  return (
    <Modal open onClose={onClose} title="GradeEditor">
      Pendiente
    </Modal>
  );
}
