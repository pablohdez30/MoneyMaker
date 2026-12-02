import { Monitor, Moon, Sun } from 'lucide-react';
import { ColorPicker, Segmented } from '@/components/ui';
import { updateSettings } from '@/state/actions';
import { ACCENTS } from '@/state/defaults';
import { useData } from '@/state/store';
import type { ThemeMode } from '@/types';
import { CommitInput, Row, Section } from './common';

export function AppearanceSection() {
  const settings = useData((s) => s.settings);
  return (
    <>
      <Section title="Tema" description="El modo «Sistema» sigue el ajuste claro u oscuro de tu dispositivo.">
        <Segmented<ThemeMode>
          block
          ariaLabel="Tema"
          value={settings.theme}
          onChange={(theme) => updateSettings({ theme })}
          options={[
            { value: 'light', label: 'Claro', icon: <Sun className="size-4" /> },
            { value: 'dark', label: 'Oscuro', icon: <Moon className="size-4" /> },
            { value: 'system', label: 'Sistema', icon: <Monitor className="size-4" /> },
          ]}
        />
      </Section>

      <Section title="Color principal" description="Se usa en botones, enlaces y elementos destacados. Cada asignatura tiene además su propio color.">
        <ColorPicker value={settings.accent} onChange={(accent) => updateSettings({ accent })} colors={ACCENTS.map((a) => a.value)} />
      </Section>

      <Section title="Tu nombre">
        <Row label="Nombre" description="Aparece en el saludo de la pantalla de inicio." stack>
          <CommitInput
            value={settings.userName}
            onCommit={(userName) => updateSettings({ userName })}
            placeholder="Opcional"
            maxLength={40}
            autoComplete="given-name"
            className="sm:w-64"
          />
        </Row>
      </Section>
    </>
  );
}
