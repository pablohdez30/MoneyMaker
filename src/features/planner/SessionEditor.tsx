import { Modal } from '@/components/ui';
import type { EditorProps } from '@/state/ui';

export function SessionEditor({ onClose }: EditorProps<'session'>) {
  return (
    <Modal open onClose={onClose} title="SessionEditor">
      Pendiente
    </Modal>
  );
}
