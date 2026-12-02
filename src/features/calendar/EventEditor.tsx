import { Modal } from '@/components/ui';
import type { EditorProps } from '@/state/ui';

export function EventEditor({ onClose }: EditorProps<'event'>) {
  return (
    <Modal open onClose={onClose} title="EventEditor">
      Pendiente
    </Modal>
  );
}
