import { Modal } from '@/components/ui';
import type { EditorProps } from '@/state/ui';

export function LogEditor({ onClose }: EditorProps<'log'>) {
  return (
    <Modal open onClose={onClose} title="LogEditor">
      Pendiente
    </Modal>
  );
}
