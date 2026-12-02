import { Modal } from '@/components/ui';
import type { EditorProps } from '@/state/ui';

export function TaskEditor({ onClose }: EditorProps<'task'>) {
  return (
    <Modal open onClose={onClose} title="TaskEditor">
      Pendiente
    </Modal>
  );
}
