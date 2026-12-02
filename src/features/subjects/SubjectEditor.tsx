import { Modal } from '@/components/ui';
import type { EditorProps } from '@/state/ui';

export function SubjectEditor({ onClose }: EditorProps<'subject'>) {
  return (
    <Modal open onClose={onClose} title="SubjectEditor">
      Pendiente
    </Modal>
  );
}
