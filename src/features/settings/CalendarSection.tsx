import { Select, Switch } from '@/components/ui';
import { updateSettings } from '@/state/actions';
import { useData } from '@/state/store';
import type { CalendarSettings, CalendarView } from '@/types';
import { Row, Section } from './common';

const VIEWS: { value: CalendarView; label: string }[] = [
  { value: 'day', label: 'Día' },
  { value: 'week', label: 'Semana' },
  { value: 'month', label: 'Mes' },
  { value: 'year', label: 'Año' },
  { value: 'agenda', label: 'Agenda' },
];

const hours = Array.from({ length: 25 }, (_, h) => h);
const hourLabel = (h: number) => `${String(h).padStart(2, '0')}:00`;

export function CalendarSection() {
  const cal = useData((s) => s.settings.calendar);
  const patch = (p: Partial<CalendarSettings>) => updateSettings((s) => ({ ...s, calendar: { ...s.calendar, ...p } }));

  return (
    <>
      <Section title="Formato del calendario" description="Las semanas empiezan siempre en lunes y las fechas se muestran en formato español (día/mes/año).">
        <Row label="Vista al abrir el calendario" stack>
          <Select value={cal.defaultView} onChange={(e) => patch({ defaultView: e.target.value as CalendarView })} className="sm:w-44" aria-label="Vista inicial">
            {VIEWS.map((v) => (
              <option key={v.value} value={v.value}>
                {v.label}
              </option>
            ))}
          </Select>
        </Row>
        <Row label="Mostrar sábado y domingo" description="En las vistas de semana y mes.">
          <Switch checked={cal.showWeekends} onChange={(showWeekends) => patch({ showWeekends })} />
        </Row>
        <Row label="Mostrar el número de semana">
          <Switch checked={cal.showWeekNumbers} onChange={(showWeekNumbers) => patch({ showWeekNumbers })} />
        </Row>
      </Section>

      <Section title="Horario visible" description="Franja de horas que se muestra en las vistas de día y semana.">
        <Row label="Desde" stack>
          <Select
            value={cal.dayStartHour}
            onChange={(e) => {
              const dayStartHour = Number(e.target.value);
              patch({ dayStartHour, dayEndHour: Math.max(cal.dayEndHour, dayStartHour + 4) });
            }}
            className="sm:w-32"
            aria-label="Hora de inicio"
          >
            {hours.slice(0, 20).map((h) => (
              <option key={h} value={h}>
                {hourLabel(h)}
              </option>
            ))}
          </Select>
        </Row>
        <Row label="Hasta" stack>
          <Select value={cal.dayEndHour} onChange={(e) => patch({ dayEndHour: Number(e.target.value) })} className="sm:w-32" aria-label="Hora de fin">
            {hours
              .filter((h) => h >= cal.dayStartHour + 4)
              .map((h) => (
                <option key={h} value={h}>
                  {h === 24 ? '24:00' : hourLabel(h)}
                </option>
              ))}
          </Select>
        </Row>
      </Section>
    </>
  );
}
