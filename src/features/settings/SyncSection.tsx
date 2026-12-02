import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Check, Cloud, Copy, ExternalLink, Link2, LogOut, RefreshCw, Unplug } from 'lucide-react';
import schemaSql from '../../../supabase/schema.sql?raw';
import { Banner, Button, Field, Input, Segmented, Spinner } from '@/components/ui';
import { fmtDate } from '@/lib/dates';
import { pluralize } from '@/lib/format';
import { APP_NAME } from '@/state/defaults';
import { confirmDialog, toast } from '@/state/ui';
import { removeSyncConfig, saveSyncConfig, signIn, signOut, signUp, syncNow, useSync } from '@/sync/engine';
import { Row, Section, Steps } from './common';

/* El enlace para configurar otro dispositivo lleva la URL y la clave pública del proyecto. */
function encodeConfig(url: string, anonKey: string): string {
  const json = JSON.stringify({ u: url, k: anonKey });
  return btoa(unescape(encodeURIComponent(json))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decodeConfig(code: string): { url: string; anonKey: string } | null {
  try {
    const b64 = code.replace(/-/g, '+').replace(/_/g, '/');
    const parsed = JSON.parse(decodeURIComponent(escape(atob(b64)))) as { u?: unknown; k?: unknown };
    if (typeof parsed.u === 'string' && typeof parsed.k === 'string') return { url: parsed.u, anonKey: parsed.k };
  } catch {
    /* enlace incorrecto */
  }
  return null;
}

async function copyText(text: string, okMessage: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    toast(okMessage, { type: 'success' });
  } catch {
    toast('No se ha podido copiar. Selecciona el texto y cópialo a mano.', { type: 'error' });
  }
}

function ExtLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-accent hover:underline">
      {children}
      <ExternalLink className="size-3" />
    </a>
  );
}

export function SyncSection() {
  const { config, email, status, error, lastSyncAt, pending } = useSync();
  const [params, setParams] = useSearchParams();
  const linked = useMemo(() => {
    const code = params.get('cfg');
    return code ? decodeConfig(code) : null;
  }, [params]);

  const [url, setUrl] = useState(config?.url ?? '');
  const [anonKey, setAnonKey] = useState(config?.anonKey ?? '');
  const [editingConfig, setEditingConfig] = useState(false);
  const [authMode, setAuthMode] = useState<'in' | 'up'>('in');
  const [mail, setMail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showSql, setShowSql] = useState(false);

  useEffect(() => {
    setUrl(config?.url ?? '');
    setAnonKey(config?.anonKey ?? '');
  }, [config]);

  const clearLinkParam = () => {
    const next = new URLSearchParams(params);
    next.delete('cfg');
    setParams(next, { replace: true });
  };

  const saveConfig = async (cfg: { url: string; anonKey: string }) => {
    setBusy('config');
    setFormError(null);
    const problem = await saveSyncConfig(cfg);
    setBusy(null);
    if (problem) {
      setFormError(problem);
      return false;
    }
    setEditingConfig(false);
    toast('Proyecto conectado. Ahora inicia sesión o crea tu cuenta.', { type: 'success' });
    return true;
  };

  const submitAuth = async () => {
    setFormError(null);
    setNotice(null);
    if (!/^\S+@\S+\.\S+$/.test(mail.trim())) {
      setFormError('Escribe un correo electrónico válido.');
      return;
    }
    if (password.length < 6) {
      setFormError('La contraseña debe tener al menos 6 caracteres.');
      return;
    }
    setBusy('auth');
    if (authMode === 'in') {
      const problem = await signIn(mail, password);
      if (problem) setFormError(problem);
      else {
        setPassword('');
        toast('Sesión iniciada. Sincronizando…', { type: 'success' });
      }
    } else {
      const result = await signUp(mail, password);
      if (result.error) setFormError(result.error);
      else if (result.confirm) {
        setNotice('Te hemos enviado un correo para confirmar la cuenta. Ábrelo, pulsa el enlace y después inicia sesión aquí.');
        setAuthMode('in');
      } else {
        setPassword('');
        toast('Cuenta creada. Tus datos ya se están subiendo.', { type: 'success' });
      }
    }
    setBusy(null);
  };

  const shareLink = config ? `${location.origin}${location.pathname}#/ajustes?seccion=sincronizacion&cfg=${encodeConfig(config.url, config.anonKey)}` : '';
  const signedIn = !!email;

  const statusText = {
    off: 'Sin iniciar sesión',
    idle: pending > 0 ? `${pluralize(pending, 'cambio pendiente', 'cambios pendientes')} de subir` : 'Todo sincronizado',
    syncing: 'Sincronizando…',
    offline: 'Sin conexión: se sincronizará al recuperarla',
    error: 'Error al sincronizar',
  }[status];

  return (
    <>
      <Section
        title="Sincronizar entre dispositivos"
        description={`${APP_NAME} guarda todo en el propio dispositivo. Para tener los mismos datos en el móvil, la tableta y el ordenador hace falta un sitio en internet donde reunirlos: la app usa tu propio proyecto gratuito de Supabase, sin cuotas y sin que nadie más vea tus datos.`}
      >
        {signedIn ? (
          <>
            <Banner tone={status === 'error' ? 'danger' : status === 'offline' ? 'warn' : 'ok'} title={statusText}>
              {status === 'error' && error ? error : `Sesión iniciada como ${email}.`}
            </Banner>
            <div className="mt-4">
              <Row label="Última sincronización" description="Se sincroniza sola al abrir la app, al hacer cambios y al recuperar la conexión.">
                <span className="text-sm tabular text-muted">{lastSyncAt ? fmtDate(new Date(lastSyncAt), "d MMM, HH:mm") : 'Todavía no'}</span>
              </Row>
              <Row label="Sincronizar ahora">
                <Button size="sm" icon={status === 'syncing' ? <Spinner /> : <RefreshCw className="size-4" />} disabled={status === 'syncing'} onClick={() => void syncNow()}>
                  Sincronizar
                </Button>
              </Row>
              <Row label="Cerrar sesión" description="Los datos se quedan en este dispositivo; solo deja de sincronizar.">
                <Button
                  size="sm"
                  icon={<LogOut className="size-4" />}
                  onClick={async () => {
                    const ok = await confirmDialog({
                      title: '¿Cerrar sesión?',
                      message: pending > 0 ? `Hay ${pending} cambios sin subir que se quedarán solo en este dispositivo hasta que vuelvas a iniciar sesión.` : 'Los datos seguirán en este dispositivo.',
                      confirmLabel: 'Cerrar sesión',
                    });
                    if (ok) await signOut();
                  }}
                >
                  Salir
                </Button>
              </Row>
            </div>
          </>
        ) : (
          <Banner tone="info" title="Ahora mismo los datos están solo en este dispositivo">
            Sigue los pasos de abajo una vez (unos 5 minutos). En los demás dispositivos bastará con abrir un enlace e iniciar sesión.
          </Banner>
        )}
      </Section>

      {linked && (!config || config.url !== linked.url || config.anonKey !== linked.anonKey) && (
        <Section title="Configuración recibida por enlace" description="Has abierto un enlace de configuración creado en otro dispositivo.">
          <p className="mb-3 break-all rounded-xl bg-surface-2 px-3 py-2 text-xs text-muted">{linked.url}</p>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="primary"
              icon={busy === 'config' ? <Spinner /> : <Check className="size-4" />}
              disabled={!!busy}
              onClick={async () => {
                if (await saveConfig(linked)) clearLinkParam();
              }}
            >
              Usar esta configuración
            </Button>
            <Button variant="ghost" onClick={clearLinkParam}>
              Descartar
            </Button>
          </div>
          {formError && <p className="mt-2 text-xs text-danger">{formError}</p>}
        </Section>
      )}

      {(!config || editingConfig) && (
        <Section title="1 · Crea tu proyecto gratuito" description="Solo hay que hacerlo una vez, desde cualquier dispositivo (es más cómodo en un ordenador).">
          <Steps
            items={[
              <>
                Entra en <ExtLink href="https://supabase.com/dashboard">supabase.com</ExtLink>, crea una cuenta gratuita y pulsa «New project». Elige una
                región europea y apunta la contraseña de la base de datos (no la vas a necesitar aquí).
              </>,
              <>
                En el proyecto, abre <strong>SQL Editor</strong>, pega el código de preparación y pulsa «Run».{' '}
                <button type="button" className="font-medium text-accent hover:underline" onClick={() => void copyText(schemaSql, 'Código copiado. Pégalo en el SQL Editor de Supabase.')}>
                  Copiar el código
                </button>{' '}
                ·{' '}
                <button type="button" className="font-medium text-accent hover:underline" onClick={() => setShowSql((v) => !v)}>
                  {showSql ? 'Ocultarlo' : 'Verlo'}
                </button>
              </>,
              <>
                Recomendado: en <strong>Authentication → Sign In / Providers → Email</strong>, desactiva «Confirm email». Así podrás entrar al momento sin
                esperar un correo de confirmación.
              </>,
              <>
                En <strong>Project Settings → API Keys</strong> (o «Data API») copia la <strong>Project URL</strong> y la clave pública{' '}
                <strong>anon / publishable</strong>, y pégalas aquí abajo. Nunca uses la clave «service_role» o «secret».
              </>,
            ]}
          />
          {showSql && (
            <pre className="mt-3 max-h-64 overflow-auto rounded-xl bg-surface-2 p-3 text-[11px] leading-relaxed text-muted">{schemaSql}</pre>
          )}
          <div className="mt-4 grid gap-3">
            <Field label="Project URL">
              <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://xxxxxxxx.supabase.co" autoCapitalize="none" autoCorrect="off" spellCheck={false} inputMode="url" className="h-10" />
            </Field>
            <Field label="Clave pública (anon / publishable)" hint="Es pública por diseño: tus datos los protege la seguridad por filas que crea el código del paso 2.">
              <Input value={anonKey} onChange={(e) => setAnonKey(e.target.value)} placeholder="eyJhbGciOi… o sb_publishable_…" autoCapitalize="none" autoCorrect="off" spellCheck={false} className="h-10 font-mono text-xs" />
            </Field>
            {formError && !signedIn && <p className="text-xs text-danger">{formError}</p>}
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" icon={busy === 'config' ? <Spinner /> : <Cloud className="size-4" />} disabled={!!busy || !url.trim() || !anonKey.trim()} onClick={() => void saveConfig({ url, anonKey })}>
                Conectar proyecto
              </Button>
              {editingConfig && (
                <Button variant="ghost" onClick={() => setEditingConfig(false)}>
                  Cancelar
                </Button>
              )}
            </div>
          </div>
        </Section>
      )}

      {config && !editingConfig && !signedIn && (
        <Section title="2 · Inicia sesión" description="La primera vez, crea tu cuenta (es de tu propio proyecto: solo existe ahí). En los demás dispositivos, inicia sesión con el mismo correo y contraseña.">
          <Segmented<'in' | 'up'>
            block
            ariaLabel="Acceso"
            value={authMode}
            onChange={(m) => {
              setAuthMode(m);
              setFormError(null);
            }}
            options={[
              { value: 'in', label: 'Iniciar sesión' },
              { value: 'up', label: 'Crear cuenta' },
            ]}
          />
          <form
            className="mt-4 grid gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              void submitAuth();
            }}
          >
            <Field label="Correo electrónico">
              <Input type="email" value={mail} onChange={(e) => setMail(e.target.value)} autoComplete="email" autoCapitalize="none" className="h-10" />
            </Field>
            <Field label="Contraseña" hint={authMode === 'up' ? 'Mínimo 6 caracteres. Guárdala bien: la necesitarás en cada dispositivo.' : undefined}>
              <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={authMode === 'up' ? 'new-password' : 'current-password'} className="h-10" />
            </Field>
            {notice && <Banner tone="info">{notice}</Banner>}
            {formError && <p role="alert" className="text-xs text-danger">{formError}</p>}
            {status === 'off' && error && !formError && <p className="text-xs text-danger">{error}</p>}
            <Button type="submit" variant="primary" disabled={!!busy} icon={busy === 'auth' ? <Spinner /> : undefined}>
              {authMode === 'in' ? 'Iniciar sesión' : 'Crear cuenta y subir mis datos'}
            </Button>
          </form>
          <p className="mt-3 text-xs leading-relaxed text-muted">
            Al iniciar sesión se combinan los datos de este dispositivo con los de la cuenta: no se borra nada, y si un mismo elemento está en los dos
            sitios se conserva la versión más reciente. Los ajustes (tema, disponibilidad, avisos) se toman de la cuenta si ya existen.
          </p>
        </Section>
      )}

      {config && !editingConfig && (
        <Section title="Otros dispositivos" description="Para no tener que copiar la URL y la clave a mano en el iPad o en el ordenador.">
          <Steps
            items={[
              <>Abre {APP_NAME} en el otro dispositivo (e instálala si quieres).</>,
              <>Abre en él este enlace de configuración (envíatelo por AirDrop, correo o mensaje) y pulsa «Usar esta configuración».</>,
              <>Inicia sesión con el mismo correo y contraseña. Los datos aparecerán en unos segundos.</>,
            ]}
          />
          <div className="mt-4 flex flex-wrap gap-2">
            <Button icon={<Copy className="size-4" />} onClick={() => void copyText(shareLink, 'Enlace copiado.')}>
              Copiar enlace
            </Button>
            {typeof navigator.share === 'function' && (
              <Button
                icon={<Link2 className="size-4" />}
                onClick={() => void navigator.share({ title: `Configurar ${APP_NAME}`, url: shareLink }).catch(() => undefined)}
              >
                Compartir…
              </Button>
            )}
          </div>
          <p className="mt-3 text-xs text-faint">El enlace contiene solo la dirección y la clave pública del proyecto, nunca tu contraseña ni tus datos.</p>
          <div className="mt-4 border-t border-line pt-3">
            <Row label="Proyecto conectado" description={<span className="break-all">{config.url}</span>} stack>
              <div className="flex gap-2">
                <Button size="sm" onClick={() => setEditingConfig(true)}>
                  Cambiar
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  icon={<Unplug className="size-4" />}
                  onClick={async () => {
                    const ok = await confirmDialog({
                      title: '¿Desconectar el proyecto?',
                      message: 'Se cerrará la sesión y este dispositivo dejará de sincronizar. Los datos se quedan en el dispositivo y en tu proyecto.',
                      confirmLabel: 'Desconectar',
                      danger: true,
                    });
                    if (ok) await removeSyncConfig();
                  }}
                >
                  Desconectar
                </Button>
              </div>
            </Row>
          </div>
        </Section>
      )}

      <Section title="Cómo funciona y límites del plan gratuito">
        <ul className="list-disc space-y-2 pl-5 text-[13px] leading-relaxed text-muted">
          <li>
            <strong className="text-ink">Sin conexión sigue funcionando.</strong> Los cambios se guardan en el dispositivo y se suben cuando vuelve la red.
          </li>
          <li>
            <strong className="text-ink">Conflictos.</strong> Si editas lo mismo en dos dispositivos sin conexión, se conserva la última modificación de
            cada elemento (una tarea, una nota…). Lo demás se combina.
          </li>
          <li>
            <strong className="text-ink">Archivos adjuntos.</strong> No se sincronizan: se quedan en el dispositivo donde los añadiste (sí van en la copia
            de seguridad).
          </li>
          <li>
            <strong className="text-ink">Plan gratuito de Supabase.</strong> Sobra para uso personal (500 MB de base de datos; los datos de un curso entero
            ocupan muy poco). Su límite más importante: <strong className="text-ink">un proyecto gratuito se pausa si pasa alrededor de una semana sin
            actividad</strong>. No se pierde nada: los datos siguen en tus dispositivos y basta con pulsar «Restore» en el panel de Supabase para reanudarlo.
            Si abres la app con frecuencia, no llega a pausarse.
          </li>
          <li>
            <strong className="text-ink">Correos.</strong> El servicio de correo incluido en el plan gratuito envía muy pocos mensajes por hora; por eso se
            recomienda desactivar «Confirm email». Si olvidas la contraseña: en el panel (Authentication → Users) borra tu usuario y vuelve a crear la
            cuenta desde un dispositivo que conserve tus datos; se subirán de nuevo.
          </li>
          <li>
            Estas condiciones las fija Supabase y pueden cambiar: consulta <ExtLink href="https://supabase.com/pricing">supabase.com/pricing</ExtLink>.
          </li>
          <li>
            <strong className="text-ink">Alternativa sin cuentas:</strong> en Datos y copias puedes exportar una copia en un dispositivo e importarla en
            otro (modo «Combinar»).
          </li>
        </ul>
      </Section>
    </>
  );
}
