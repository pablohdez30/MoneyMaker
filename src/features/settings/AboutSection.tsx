import { APP_NAME, APP_VERSION } from '@/state/defaults';
import { Row, Section } from './common';

export function AboutSection() {
  return (
    <>
      <Section title={APP_NAME} description="Organizador académico: tareas, calendario, plan de estudio, asignaturas y notas en una sola aplicación.">
        <Row label="Versión">
          <span className="text-sm tabular text-muted">{APP_VERSION}</span>
        </Row>
        <Row label="Idioma y formato" description="Español, semanas de lunes a domingo, fechas día/mes/año y coma decimal.">
          <span className="text-sm text-muted">es-ES</span>
        </Row>
      </Section>

      <Section title="Privacidad">
        <ul className="list-disc space-y-2 pl-5 text-[13px] leading-relaxed text-muted">
          <li>Tus datos se guardan en tu dispositivo. La app no tiene servidor propio, ni publicidad, ni analítica, ni registro obligatorio.</li>
          <li>
            Solo salen del dispositivo si tú lo decides: al activar la sincronización (van a tu propio proyecto de Supabase, protegidos con tu cuenta) o al
            exportar una copia.
          </li>
          <li>El planificador de estudio es un algoritmo que se ejecuta en el dispositivo: no usa ninguna inteligencia artificial externa ni de pago.</li>
        </ul>
      </Section>

      <Section title="Cómo se calculan las notas">
        <ul className="list-disc space-y-2 pl-5 text-[13px] leading-relaxed text-muted">
          <li>
            Cada evaluación reparte el 100 % entre categorías (exámenes, trabajos…). Dentro de una categoría, las notas valen lo mismo o tienen su propio
            porcentaje; en ningún caso se cuenta dos veces el peso de la categoría.
          </li>
          <li>
            <strong className="text-ink">Las notas pendientes no cuentan como cero.</strong> La nota «provisional» se calcula solo con lo ya calificado; pasa
            a «definitiva» cuando está todo puesto.
          </li>
          <li>Si los porcentajes no suman 100 %, la app te avisa y, mientras tanto, reparte en proporción.</li>
          <li>El simulador trabaja con notas hipotéticas y nunca modifica las reales.</li>
        </ul>
      </Section>
    </>
  );
}
