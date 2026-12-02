import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { BellRing, CalendarPlus, Send } from 'lucide-react';
import { Badge, Banner, Button, Switch, TimeField, cx } from '@/components/ui';
import { fmtDate } from '@/lib/dates';
import { exportICS } from '@/lib/exporters';
import {
  isIOS,
  isStandalone,
  notificationPermission,
  requestNotificationPermission,
  showSystemNotification,
  type PermissionState,
} from '@/lib/notify';
import { updateSettings } from '@/state/actions';
import { APP_NAME, REMINDER_PRESETS } from '@/state/defaults';
import { upcomingReminders } from '@/state/inbox';
import { useData } from '@/state/store';
import { toast } from '@/state/ui';
import type { NotificationRule, NotificationSettings } from '@/types';
import { Row, Section } from './common';

type RuleKey = 'exams' | 'tasks' | 'events' | 'sessions';

const RULES: { key: RuleKey; label: string; description: string; offsetsHint: string }[] = [
  { key: 'exams', label: 'Exámenes', description: 'Avisos antes de cada examen.', offsetsHint: 'Antelación por defecto al crear un examen' },
  { key: 'tasks', label: 'Tareas, trabajos y entregas', description: 'Avisos antes de la fecha límite.', offsetsHint: 'Antelación por defecto al crear una tarea con fecha' },
  { key: 'events', label: 'Eventos y actividades', description: 'Clases sueltas, actividades personales y otros eventos.', offsetsHint: 'Antelación por defecto al crear un evento' },
  { key: 'sessions', label: 'Sesiones de estudio y repasos', description: 'Aviso cuando empieza cada sesión planificada con hora.', offsetsHint: 'Cuándo avisar de cada sesión' },
];

const KIND_LABEL: Record<string, string> = {
  exam: 'Examen',
  task: 'Tarea',
  event: 'Evento',
  session: 'Estudio',
  overdue: 'Atrasadas',
  daily: 'Plan del día',
};

function OffsetChips({ value, onChange, disabled }: { value: number[]; onChange: (next: number[]) => void; disabled?: boolean }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {REMINDER_PRESETS.map((p) => {
        const on = value.includes(p.offsetMin);
        return (
          <button
            key={p.offsetMin}
            type="button"
            disabled={disabled}
            aria-pressed={on}
            onClick={() => {
              const next = on ? value.filter((v) => v !== p.offsetMin) : [...value, p.offsetMin];
              onChange(next.sort((a, b) => b - a));
            }}
            className={cx(
              'rounded-full border px-2.5 py-1 text-xs font-medium transition disabled:opacity-50',
              on ? 'border-accent bg-accent/10 text-accent' : 'border-line text-muted hover:bg-surface-2',
            )}
          >
            {p.label}
          </button>
        );
      })}
    </div>
  );
}

export function NotificationsSection() {
  const n = useData((s) => s.settings.notifications);
  const data = useData();
  const [permission, setPermission] = useState<PermissionState>(notificationPermission());
  const ios = isIOS();
  const standalone = isStandalone();
  const needsInstall = ios && !standalone;

  useEffect(() => {
    const refresh = () => setPermission(notificationPermission());
    document.addEventListener('visibilitychange', refresh);
    return () => document.removeEventListener('visibilitychange', refresh);
  }, []);

  const patch = (p: Partial<NotificationSettings>) => updateSettings((s) => ({ ...s, notifications: { ...s.notifications, ...p } }));
  const patchRule = (key: RuleKey, p: Partial<NotificationRule>) => patch({ [key]: { ...n[key], ...p } } as Partial<NotificationSettings>);

  const enable = async () => {
    const result = await requestNotificationPermission();
    setPermission(result);
    if (result === 'granted') {
      patch({ enabled: true });
      void showSystemNotification(`${APP_NAME}: avisos activados`, { body: 'Así verás los recordatorios de exámenes, entregas y sesiones.', tag: 'test', url: '#/' });
      toast('Notificaciones activadas.', { type: 'success' });
    } else if (result === 'denied') {
      toast('Has bloqueado las notificaciones. Puedes permitirlas en los ajustes del sistema.', { type: 'warning', duration: 6000 });
    }
  };

  const test = async () => {
    const ok = await showSystemNotification('Aviso de prueba', { body: `Si ves esto, las notificaciones de ${APP_NAME} funcionan en este dispositivo.`, tag: 'test', url: '#/ajustes?seccion=notificaciones' });
    toast(ok ? 'Notificación enviada. Si no la ves, revisa el modo No molestar o Concentración.' : 'No se ha podido mostrar la notificación en este dispositivo.', {
      type: ok ? 'success' : 'error',
      duration: 6000,
    });
  };

  const upcoming = useMemo(
    () => upcomingReminders(14).sort((a, b) => a.at - b.at),
    // Se recalcula cuando cambian los datos o los ajustes de avisos.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data.exams, data.tasks, data.events, data.sessions, n],
  );

  const active = n.enabled && permission === 'granted';

  return (
    <>
      <Section title="Notificaciones del sistema" description="Recordatorios de exámenes, entregas, tareas, sesiones de estudio, tareas atrasadas y el plan del día.">
        {permission === 'unsupported' ? (
          <Banner tone="warn" title="Este navegador no admite notificaciones">
            {ios
              ? 'En iPhone y iPad hacen falta iOS/iPadOS 16.4 o posterior y tener la app instalada en la pantalla de inicio.'
              : 'Prueba con Chrome, Edge, Firefox o Safari actualizados.'}{' '}
            Mientras tanto, los avisos aparecen dentro de la app (la campana) y puedes llevar las alarmas al calendario del dispositivo (más abajo).
          </Banner>
        ) : needsInstall ? (
          <Banner
            tone="info"
            title="Primero instala la app en la pantalla de inicio"
            action={
              <Link to="/ajustes?seccion=instalar" className="text-xs font-semibold text-accent hover:underline">
                Cómo se hace
              </Link>
            }
          >
            En iPhone y iPad, Apple solo permite notificaciones a las apps web instaladas (Compartir → Añadir a pantalla de inicio). Después abre la app
            desde su icono y vuelve aquí.
          </Banner>
        ) : permission === 'denied' ? (
          <Banner tone="danger" title="Las notificaciones están bloqueadas">
            {ios
              ? 'Ve a Ajustes del iPhone/iPad → Notificaciones → Aula y actívalas.'
              : 'Pulsa el candado de la barra de direcciones (o los ajustes del sitio) y permite las notificaciones. Después recarga la app.'}
          </Banner>
        ) : permission === 'default' ? (
          <Banner
            tone="info"
            title="Activa los avisos en este dispositivo"
            action={
              <Button size="sm" variant="primary" icon={<BellRing className="size-4" />} onClick={() => void enable()}>
                Activar
              </Button>
            }
          >
            El sistema te pedirá permiso. Hay que hacerlo una vez en cada dispositivo.
          </Banner>
        ) : (
          <Banner tone={n.enabled ? 'ok' : 'info'} title={n.enabled ? 'Notificaciones activadas en este dispositivo' : 'Permiso concedido'}>
            {n.enabled ? 'Recibirás los avisos mientras la app esté abierta o en segundo plano.' : 'Activa el interruptor para empezar a recibir avisos.'}
          </Banner>
        )}

        <div className="mt-4">
          <Row label="Mostrar notificaciones" description="Si lo desactivas, los avisos siguen apareciendo dentro de la app (la campana).">
            <Switch
              checked={n.enabled}
              onChange={(enabled) => {
                if (enabled && permission !== 'granted') void enable();
                else patch({ enabled });
              }}
              disabled={permission === 'unsupported' || permission === 'denied' || needsInstall}
            />
          </Row>
          {permission === 'granted' && (
            <Row label="Probar" description="Envía una notificación de prueba ahora mismo.">
              <Button size="sm" icon={<Send className="size-4" />} onClick={() => void test()}>
                Enviar prueba
              </Button>
            </Row>
          )}
        </div>
      </Section>

      <Section
        title="Qué avisos quieres"
        description="Cada examen, tarea o evento puede tener además sus propios recordatorios (incluida una fecha y hora personalizadas) desde su ficha."
      >
        <div className="space-y-4">
          {RULES.map((r) => (
            <div key={r.key} className="border-t border-line pt-4 first:border-t-0 first:pt-0">
              <Switch checked={n[r.key].enabled} onChange={(enabled) => patchRule(r.key, { enabled })} label={r.label} description={r.description} />
              {n[r.key].enabled && (
                <div className="mt-3">
                  <p className="mb-1.5 text-xs text-muted">{r.offsetsHint}:</p>
                  <OffsetChips value={n[r.key].offsets} onChange={(offsets) => patchRule(r.key, { offsets })} />
                </div>
              )}
            </div>
          ))}
        </div>
      </Section>

      <Section title="Resúmenes diarios">
        <Row label="Tareas atrasadas" description="Un aviso al día si tienes tareas con la fecha límite pasada.">
          <div className="flex items-center gap-2">
            {n.overdue.enabled && (
              <TimeField value={n.overdue.time} onChange={(time) => time && patch({ overdue: { ...n.overdue, time } })} className="w-28" aria-label="Hora del aviso de tareas atrasadas" />
            )}
            <Switch checked={n.overdue.enabled} onChange={(enabled) => patch({ overdue: { ...n.overdue, enabled } })} />
          </div>
        </Row>
        <Row label="Plan del día" description="Resumen por la mañana: sesiones de estudio, tareas y exámenes de hoy.">
          <div className="flex items-center gap-2">
            {n.dailyPlan.enabled && (
              <TimeField value={n.dailyPlan.time} onChange={(time) => time && patch({ dailyPlan: { ...n.dailyPlan, time } })} className="w-28" aria-label="Hora del plan del día" />
            )}
            <Switch checked={n.dailyPlan.enabled} onChange={(enabled) => patch({ dailyPlan: { ...n.dailyPlan, enabled } })} />
          </div>
        </Row>
        <Row label="Hora de referencia" description="Para lo que no tiene hora concreta: «1 día antes» de una entrega sin hora se cuenta desde esta hora.">
          <TimeField value={n.allDayTime} onChange={(allDayTime) => allDayTime && patch({ allDayTime })} className="w-28" aria-label="Hora de referencia" />
        </Row>
      </Section>

      <Section
        title="Con la app cerrada"
        description="Importante: lee esto para no llevarte sorpresas."
      >
        <div className="space-y-3 text-[13px] leading-relaxed text-muted">
          <p>
            <strong className="text-ink">Qué funciona sin nada más:</strong> los avisos se muestran mientras la app está abierta o en segundo plano. Si un
            aviso «sonó» con la app totalmente cerrada, no se pierde: lo verás en la campana al abrirla, marcado como pendiente.
          </p>
          <p>
            <strong className="text-ink">La limitación:</strong> una app web no puede programar una notificación para más tarde por sí sola. Para avisar con
            la app cerrada hace falta un servidor que envíe notificaciones push (en iPhone y iPad, además, con la app instalada). {APP_NAME} funciona sin
            servidor, así que no lo hace por defecto.
          </p>
          <p>
            <strong className="text-ink">La alternativa fiable y gratuita:</strong> exporta tus exámenes, entregas y sesiones al calendario del dispositivo
            (Apple Calendar, Google Calendar…). Los recordatorios viajan como alarmas del calendario, que sí suenan siempre, con la app cerrada y sin
            conexión.
          </p>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button
            icon={<CalendarPlus className="size-4" />}
            onClick={() =>
              void exportICS({ from: fmtDate(new Date(), 'yyyy-MM-dd'), classes: false })
                .then(() => toast('Calendario exportado. Ábrelo para añadirlo al calendario del dispositivo.', { type: 'success', duration: 6000 }))
                .catch(() => toast('No se ha podido exportar el calendario.', { type: 'error' }))
            }
          >
            Exportar con alarmas (.ics)
          </Button>
        </div>
        <p className="mt-3 text-xs text-faint">
          Vuelve a exportar cuando añadas exámenes o cambies fechas: el calendario del sistema no se actualiza solo. En el archivo README del proyecto
          se explica qué haría falta para añadir notificaciones push con servidor más adelante.
        </p>
      </Section>

      <Section title="Próximos avisos" description="Lo que está programado para los próximos 14 días con la configuración actual.">
        {upcoming.length === 0 ? (
          <p className="text-[13px] text-muted">No hay avisos programados. Añade recordatorios a tus exámenes y tareas, o activa los resúmenes diarios.</p>
        ) : (
          <ul className="divide-y divide-line">
            {upcoming.slice(0, 25).map((r) => (
              <li key={r.key} className="flex items-start gap-3 py-2.5 first:pt-0 last:pb-0">
                <div className="w-[92px] shrink-0 text-xs tabular text-muted">
                  <div className="font-medium text-ink">{fmtDate(new Date(r.at), 'EEE d MMM')}</div>
                  <div>{fmtDate(new Date(r.at), 'HH:mm')}</div>
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-medium text-ink">{r.title}</p>
                  <p className="truncate text-xs text-muted">{r.body}</p>
                </div>
                <Badge>{KIND_LABEL[r.kind] ?? r.kind}</Badge>
              </li>
            ))}
          </ul>
        )}
        {upcoming.length > 25 && <p className="mt-2 text-xs text-faint">…y {upcoming.length - 25} más.</p>}
        {!active && upcoming.length > 0 && (
          <p className="mt-3 text-xs text-warn">Las notificaciones del sistema están desactivadas: estos avisos solo aparecerán dentro de la app.</p>
        )}
      </Section>
    </>
  );
}
