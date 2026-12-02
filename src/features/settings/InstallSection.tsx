import { useState } from 'react';
import { CheckCircle2, Download, MonitorSmartphone, Share, SquarePlus } from 'lucide-react';
import { Banner, Button, Segmented } from '@/components/ui';
import { promptInstall, useCanInstall } from '@/lib/install';
import { isAndroid, isIOS, isStandalone } from '@/lib/notify';
import { APP_NAME } from '@/state/defaults';
import { toast } from '@/state/ui';
import { Section, Steps } from './common';

type Platform = 'ios' | 'android' | 'desktop';

export function InstallSection() {
  const canInstall = useCanInstall();
  const standalone = isStandalone();
  const [platform, setPlatform] = useState<Platform>(isIOS() ? 'ios' : isAndroid() ? 'android' : 'desktop');

  return (
    <>
      <Section
        title={`Instalar ${APP_NAME}`}
        description="Es una aplicación web instalable (PWA): no pasa por la App Store ni por Google Play, no tiene cuotas y ocupa muy poco. Una vez instalada se abre a pantalla completa, con su icono, y funciona sin conexión."
      >
        {standalone ? (
          <Banner tone="ok" title="Ya la tienes instalada en este dispositivo">
            La estás usando como aplicación. Para tenerla en otro dispositivo, abre la misma dirección web en él y sigue estos pasos.
          </Banner>
        ) : canInstall ? (
          <Banner
            tone="info"
            title="Este navegador puede instalarla con un clic"
            action={
              <Button
                size="sm"
                variant="primary"
                icon={<Download className="size-4" />}
                onClick={() =>
                  void promptInstall().then((ok) => {
                    if (ok) toast(`${APP_NAME} instalada.`, { type: 'success' });
                  })
                }
              >
                Instalar
              </Button>
            }
          >
            Se añadirá a tu pantalla de inicio o a tus aplicaciones.
          </Banner>
        ) : (
          <Banner tone="info" title="Sigue los pasos de tu dispositivo">
            La instalación se hace desde el menú del navegador.
          </Banner>
        )}

        <div className="mt-4">
          <Segmented<Platform>
            block
            ariaLabel="Dispositivo"
            value={platform}
            onChange={setPlatform}
            options={[
              { value: 'ios', label: 'iPhone / iPad' },
              { value: 'android', label: 'Android' },
              { value: 'desktop', label: 'Ordenador' },
            ]}
          />
        </div>

        <div className="mt-4">
          {platform === 'ios' && (
            <>
              <Steps
                items={[
                  <>
                    Abre esta página en <strong>Safari</strong> (en iOS 16.4 o posterior también vale Chrome o Edge).
                  </>,
                  <>
                    Pulsa el botón <strong>Compartir</strong> <Share className="inline size-4 align-text-bottom text-accent" /> (abajo en iPhone, arriba en iPad).
                  </>,
                  <>
                    Desliza y elige <strong>«Añadir a pantalla de inicio»</strong> <SquarePlus className="inline size-4 align-text-bottom text-accent" /> y confirma con «Añadir».
                  </>,
                  <>
                    Abre {APP_NAME} desde su <strong>nuevo icono</strong>. A partir de ahí úsala siempre desde el icono, no desde Safari.
                  </>,
                  <>
                    Para recibir avisos: dentro de la app instalada, ve a Ajustes → Notificaciones y pulsa «Activar» (hace falta iOS/iPadOS 16.4 o posterior).
                  </>,
                ]}
              />
              <Banner tone="warn" className="mt-4" title="Importante en iPhone y iPad">
                La app instalada y Safari guardan sus datos por separado. Si ya habías metido datos en Safari antes de instalarla, pásalos con una copia de
                seguridad (Ajustes → Datos y copias) o con la sincronización. Y recuerda: Safari puede borrar los datos de una web que no esté instalada si
                pasas semanas sin abrirla; instalada, eso no ocurre.
              </Banner>
            </>
          )}
          {platform === 'android' && (
            <Steps
              items={[
                <>
                  Abre esta página en <strong>Chrome</strong> (también funciona en Edge, Samsung Internet o Firefox).
                </>,
                <>
                  Pulsa el menú <strong>⋮</strong> y elige <strong>«Instalar aplicación»</strong> o «Añadir a pantalla de inicio». Si aparece un aviso de
                  instalación en la parte inferior, también puedes usarlo.
                </>,
                <>Confirma con «Instalar». El icono aparecerá en tu pantalla de inicio y en el cajón de aplicaciones.</>,
                <>Para recibir avisos, ve a Ajustes → Notificaciones dentro de la app y pulsa «Activar».</>,
              ]}
            />
          )}
          {platform === 'desktop' && (
            <Steps
              items={[
                <>
                  En <strong>Chrome o Edge</strong>: pulsa el icono de instalar <MonitorSmartphone className="inline size-4 align-text-bottom text-accent" /> que aparece a la derecha de la barra de direcciones (o menú ⋮ →
                  «Instalar {APP_NAME}»).
                </>,
                <>
                  En <strong>Safari (Mac)</strong>: menú Archivo → «Añadir al Dock».
                </>,
                <>
                  En <strong>Firefox</strong> no se puede instalar, pero la app funciona igual en una pestaña (incluso sin conexión).
                </>,
              ]}
            />
          )}
        </div>
      </Section>

      <Section title="Después de instalarla">
        <ul className="space-y-2.5 text-[13px] leading-relaxed text-muted">
          {[
            'Funciona sin conexión: todo se guarda en el dispositivo.',
            'Se actualiza sola: cuando haya una versión nueva verás un aviso para actualizar, y tus datos se conservan.',
            'Para tener los mismos datos en el móvil y la tableta, activa la sincronización (Ajustes → Sincronización).',
            'Haz una copia de seguridad de vez en cuando (Ajustes → Datos y copias).',
          ].map((t) => (
            <li key={t} className="flex gap-2.5">
              <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-ok" />
              <span>{t}</span>
            </li>
          ))}
        </ul>
      </Section>
    </>
  );
}
