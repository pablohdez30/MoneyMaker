import { useEffect, useRef, useState } from 'react';
import { CalendarDays, Download, FileSpreadsheet, History, ShieldCheck, Sparkles, Trash2, Upload } from 'lucide-react';
import { Banner, Button, Checkbox, Modal, Segmented, Spinner } from '@/components/ui';
import { requestPersistence, snapshotList, storageEstimate } from '@/db/db';
import { parseBackup, restoreBackup, restoreSnapshot, wipeAllData, type BackupFile, type BackupSummary } from '@/lib/backup';
import { fmtDate, todayISO } from '@/lib/dates';
import { exportBackupFile, exportGradesCSV, exportICS } from '@/lib/exporters';
import { fmtBytes, pluralize } from '@/lib/format';
import { APP_NAME } from '@/state/defaults';
import { hasSampleData, loadSampleData, removeSampleData } from '@/state/sample';
import { useActiveCourse } from '@/state/selectors';
import { useData } from '@/state/store';
import { confirmDialog, toast } from '@/state/ui';
import { useSync } from '@/sync/engine';
import { Row, Section } from './common';

const COUNT_LABELS: [keyof BackupSummary['counts'], string, string][] = [
  ['courses', 'curso', 'cursos'],
  ['subjects', 'asignatura', 'asignaturas'],
  ['tasks', 'tarea', 'tareas'],
  ['exams', 'examen', 'exámenes'],
  ['events', 'evento', 'eventos'],
  ['grades', 'nota', 'notas'],
  ['sessions', 'sesión de estudio', 'sesiones de estudio'],
  ['logs', 'registro de tiempo', 'registros de tiempo'],
];

function errorText(err: unknown): string {
  return err instanceof Error && err.message ? err.message : 'Error desconocido';
}

export function DataSection() {
  const course = useActiveCourse();
  const courses = useData((s) => s.courses);
  const data = useData();
  const syncOn = useSync((s) => s.status !== 'off');
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [pending, setPending] = useState<{ backup: BackupFile; summary: BackupSummary; name: string } | null>(null);
  const [mode, setMode] = useState<'merge' | 'replace'>('merge');
  const [snapshots, setSnapshots] = useState<{ id: string; createdAt: number; reason: string }[]>([]);
  const [storage, setStorage] = useState<{ usage: number; quota: number } | null>(null);
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [icsOpen, setIcsOpen] = useState(false);
  const [ics, setIcs] = useState({ events: true, exams: true, tasks: true, sessions: true, classes: false, onlyFuture: true });
  const [csvAll, setCsvAll] = useState(false);
  const sample = hasSampleData();

  const refresh = () => {
    void snapshotList().then(setSnapshots).catch(() => setSnapshots([]));
    void storageEstimate().then(setStorage);
    void (async () => {
      try {
        setPersisted(navigator.storage?.persisted ? await navigator.storage.persisted() : null);
      } catch {
        setPersisted(null);
      }
    })();
  };
  useEffect(refresh, []);

  const run = async (key: string, fn: () => Promise<void>, okMsg?: string) => {
    if (busy) return;
    setBusy(key);
    try {
      await fn();
      if (okMsg) toast(okMsg, { type: 'success' });
    } catch (err) {
      toast(`No se ha podido completar: ${errorText(err)}`, { type: 'error', duration: 6000 });
    } finally {
      setBusy(null);
      refresh();
    }
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 200 * 1024 * 1024) {
      toast('El archivo es demasiado grande para ser una copia de Aula.', { type: 'error' });
      return;
    }
    try {
      const result = parseBackup(await file.text());
      if (!result.ok) {
        toast(result.error, { type: 'error', duration: 7000 });
        return;
      }
      setMode('merge');
      setPending({ backup: result.backup, summary: result.summary, name: file.name });
    } catch (err) {
      toast(`No se ha podido leer el archivo: ${errorText(err)}`, { type: 'error' });
    }
  };

  const total = data.subjects.length + data.tasks.length + data.exams.length + data.events.length + data.grades.length + data.sessions.length + data.logs.length;

  return (
    <>
      <Section
        title="Guardado y protección de datos"
        description={`Todo se guarda automáticamente en este dispositivo en cuanto lo escribes, y ${APP_NAME} funciona sin conexión. Tus datos no salen del dispositivo salvo que actives la sincronización o exportes una copia.`}
      >
        <Row
          label="Almacenamiento protegido"
          description={
            persisted
              ? 'El navegador no borrará los datos aunque falte espacio.'
              : 'El navegador podría borrar los datos de la app si el dispositivo se queda sin espacio o si pasas mucho tiempo sin abrirla (en iPhone y iPad, sobre todo si no está instalada en la pantalla de inicio).'
          }
          stack
        >
          {persisted ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-ok">
              <ShieldCheck className="size-4" /> Protegido
            </span>
          ) : (
            <Button
              size="sm"
              icon={<ShieldCheck className="size-4" />}
              onClick={() =>
                void requestPersistence().then((ok) => {
                  setPersisted(ok);
                  toast(ok ? 'Almacenamiento protegido.' : 'El navegador no lo ha concedido. Instala la app y haz copias de seguridad periódicas.', {
                    type: ok ? 'success' : 'warning',
                    duration: 6000,
                  });
                })
              }
            >
              Proteger
            </Button>
          )}
        </Row>
        <Row label="Espacio usado" description={`${pluralize(total, 'registro', 'registros')} en este dispositivo.`}>
          <span className="text-sm tabular text-muted">{storage ? fmtBytes(storage.usage) : '—'}</span>
        </Row>
        {!syncOn && (
          <p className="mt-3 text-xs text-muted">
            Sin sincronización, los datos viven solo en este dispositivo: haz una copia de seguridad de vez en cuando (o activa la sincronización en
            Ajustes → Sincronización).
          </p>
        )}
      </Section>

      <Section title="Copia de seguridad" description="Un único archivo con todo: cursos, asignaturas, tareas, calendario, notas, plan de estudio, ajustes y archivos adjuntos.">
        <div className="flex flex-wrap gap-2">
          <Button
            variant="primary"
            icon={busy === 'backup' ? <Spinner /> : <Download className="size-4" />}
            disabled={!!busy}
            onClick={() => void run('backup', () => exportBackupFile(true), 'Copia de seguridad creada.')}
          >
            Exportar copia
          </Button>
          <Button icon={<Upload className="size-4" />} disabled={!!busy} onClick={() => fileRef.current?.click()}>
            Importar copia…
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => {
              void onFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </div>
        <p className="mt-3 text-xs text-muted">
          Guarda el archivo en iCloud Drive, Google Drive o envíatelo por correo. Sirve también para pasar todo a otro dispositivo sin crear ninguna
          cuenta.
        </p>
      </Section>

      <Section title="Exportar" description="Para usar tus datos en otras aplicaciones.">
        <Row
          label="Notas en CSV"
          description={
            courses.length > 1 ? (
              <span className="mt-1 block">
                <Checkbox checked={csvAll} onChange={setCsvAll}>
                  Incluir todos los cursos
                </Checkbox>
              </span>
            ) : (
              'Se abre con Excel, Numbers o Google Sheets (separador «;» y coma decimal).'
            )
          }
          stack
        >
          <Button
            size="sm"
            icon={<FileSpreadsheet className="size-4" />}
            disabled={!!busy || data.grades.length === 0}
            onClick={() => void run('csv', () => exportGradesCSV(csvAll ? null : (course?.id ?? null)), 'Notas exportadas.')}
          >
            Exportar CSV
          </Button>
        </Row>
        <Row label="Calendario en ICS" description="Para Apple Calendar, Google Calendar u Outlook. Incluye los recordatorios como alarmas." stack>
          <Button size="sm" icon={<CalendarDays className="size-4" />} disabled={!!busy} onClick={() => setIcsOpen(true)}>
            Exportar ICS…
          </Button>
        </Row>
      </Section>

      <Section
        title="Copias automáticas"
        description="Antes de restaurar, combinar o borrar datos se guarda una copia en este dispositivo (se conservan las 5 últimas)."
      >
        {snapshots.length === 0 ? (
          <p className="text-[13px] text-muted">Todavía no hay ninguna.</p>
        ) : (
          <ul className="divide-y divide-line">
            {snapshots.map((s) => (
              <li key={s.id} className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0">
                <History className="size-4 shrink-0 text-faint" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-medium text-ink">{s.reason}</p>
                  <p className="text-xs text-muted">{fmtDate(new Date(s.createdAt), "d 'de' MMMM 'de' yyyy, HH:mm")}</p>
                </div>
                <Button
                  size="sm"
                  disabled={!!busy}
                  onClick={async () => {
                    const ok = await confirmDialog({
                      title: '¿Restaurar esta copia?',
                      message: 'Los datos actuales se sustituirán por los de la copia. Antes se guardará otra copia automática del estado actual.',
                      confirmLabel: 'Restaurar',
                    });
                    if (ok) {
                      await run('snapshot', async () => {
                        if (!(await restoreSnapshot(s.id))) throw new Error('la copia ya no existe');
                      }, 'Copia restaurada.');
                    }
                  }}
                >
                  Restaurar
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Datos de ejemplo" description="Cinco asignaturas con temario, horario, notas, exámenes, tareas y un plan de estudio, para probar la app. No sustituyen a tus datos y se pueden quitar cuando quieras.">
        {sample ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="danger"
              icon={<Trash2 className="size-4" />}
              disabled={!!busy}
              onClick={async () => {
                const ok = await confirmDialog({
                  title: '¿Eliminar los datos de ejemplo?',
                  message:
                    'Se quitarán las asignaturas de ejemplo con sus notas, exámenes, tareas, eventos y sesiones. Lo que hayas creado tú se conserva (las tareas y eventos que hubieras puesto en una asignatura de ejemplo se quedan sin asignatura).',
                  confirmLabel: 'Eliminar ejemplos',
                  danger: true,
                });
                if (ok) {
                  removeSampleData();
                  toast('Datos de ejemplo eliminados.', { type: 'success' });
                }
              }}
            >
              Eliminar datos de ejemplo
            </Button>
            <Button
              disabled={!!busy}
              onClick={() => {
                loadSampleData();
                toast('Datos de ejemplo actualizados a la fecha de hoy.', { type: 'success' });
              }}
            >
              Volver a cargarlos
            </Button>
          </div>
        ) : (
          <Button
            icon={<Sparkles className="size-4" />}
            disabled={!!busy}
            onClick={() => {
              if (loadSampleData()) toast('Datos de ejemplo cargados. Puedes eliminarlos desde aquí cuando quieras.', { type: 'success', duration: 5000 });
            }}
          >
            Cargar datos de ejemplo
          </Button>
        )}
      </Section>

      <Section title="Borrar todo" description="Elimina todos los cursos, asignaturas, tareas, eventos, notas y sesiones. Se conservan el tema y el color.">
        {syncOn && (
          <Banner tone="warn" className="mb-3">
            Tienes la sincronización activada: el borrado se aplicará también en tus otros dispositivos.
          </Banner>
        )}
        <Button
          variant="danger"
          icon={<Trash2 className="size-4" />}
          disabled={!!busy}
          onClick={async () => {
            const ok = await confirmDialog({
              title: '¿Borrar todos los datos?',
              message: 'Se guardará una copia automática en este dispositivo antes de borrar, por si te arrepientes. Para mayor seguridad, exporta antes una copia.',
              confirmLabel: 'Borrar todo',
              danger: true,
            });
            if (ok) await run('wipe', wipeAllData, 'Datos borrados. Hay una copia automática más arriba.');
          }}
        >
          Borrar todos los datos
        </Button>
      </Section>

      {/* Importar copia */}
      <Modal
        open={!!pending}
        onClose={() => setPending(null)}
        title="Importar copia de seguridad"
        subtitle={pending?.name}
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setPending(null)}>
              Cancelar
            </Button>
            <Button
              variant="primary"
              disabled={!!busy}
              icon={busy === 'restore' ? <Spinner /> : undefined}
              onClick={() => {
                if (!pending) return;
                const { backup } = pending;
                void run('restore', async () => {
                  await restoreBackup(backup, mode);
                  setPending(null);
                }, mode === 'replace' ? 'Copia restaurada.' : 'Copia combinada con tus datos.');
              }}
            >
              {mode === 'replace' ? 'Sustituir mis datos' : 'Combinar'}
            </Button>
          </>
        }
      >
        {pending && (
          <div className="space-y-4">
            <div className="rounded-xl bg-surface-2 p-3 text-[13px]">
              {pending.summary.exportedAt && (
                <p className="mb-1.5 text-xs text-muted">Creada el {fmtDate(new Date(pending.summary.exportedAt), "d 'de' MMMM 'de' yyyy, HH:mm")}</p>
              )}
              <p className="text-ink">
                {COUNT_LABELS.filter(([k]) => pending.summary.counts[k] > 0)
                  .map(([k, one, many]) => pluralize(pending.summary.counts[k], one, many))
                  .join(' · ') || 'Solo ajustes'}
                {pending.summary.files > 0 ? ` · ${pluralize(pending.summary.files, 'archivo adjunto', 'archivos adjuntos')}` : ''}
              </p>
            </div>
            <Segmented<'merge' | 'replace'>
              block
              ariaLabel="Modo de importación"
              value={mode}
              onChange={setMode}
              options={[
                { value: 'merge', label: 'Combinar' },
                { value: 'replace', label: 'Sustituir' },
              ]}
            />
            <p className="text-[13px] leading-relaxed text-muted">
              {mode === 'merge'
                ? 'Se añade lo que haya en la copia a lo que ya tienes. Si un mismo elemento está en los dos sitios, se queda la versión modificada más recientemente. No se borra nada.'
                : 'Tus datos actuales se sustituyen por los de la copia: lo que no esté en ella se elimina.'}
            </p>
            <p className="text-xs text-faint">Antes de aplicar nada se guarda una copia automática del estado actual.</p>
          </div>
        )}
      </Modal>

      {/* Exportar ICS */}
      <Modal
        open={icsOpen}
        onClose={() => setIcsOpen(false)}
        title="Exportar calendario (.ics)"
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setIcsOpen(false)}>
              Cancelar
            </Button>
            <Button
              variant="primary"
              disabled={!!busy || !(ics.events || ics.exams || ics.tasks || ics.sessions || ics.classes)}
              onClick={() =>
                void run(
                  'ics',
                  async () => {
                    await exportICS({ ...ics, from: ics.onlyFuture ? todayISO() : null });
                    setIcsOpen(false);
                  },
                  'Calendario exportado.',
                )
              }
            >
              Exportar
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Checkbox checked={ics.exams} onChange={(exams) => setIcs({ ...ics, exams })}>
            Exámenes
          </Checkbox>
          <Checkbox checked={ics.tasks} onChange={(tasks) => setIcs({ ...ics, tasks })}>
            Tareas, trabajos y entregas pendientes
          </Checkbox>
          <Checkbox checked={ics.events} onChange={(events) => setIcs({ ...ics, events })}>
            Eventos y actividades personales
          </Checkbox>
          <Checkbox checked={ics.sessions} onChange={(sessions) => setIcs({ ...ics, sessions })}>
            Sesiones de estudio planificadas
          </Checkbox>
          <Checkbox checked={ics.classes} onChange={(classes) => setIcs({ ...ics, classes })}>
            Horario de clases (semanal, hasta el fin de curso)
          </Checkbox>
          <div className="border-t border-line pt-3">
            <Checkbox checked={ics.onlyFuture} onChange={(onlyFuture) => setIcs({ ...ics, onlyFuture })}>
              Solo a partir de hoy
            </Checkbox>
          </div>
          <p className="text-xs leading-relaxed text-muted">
            Al abrir el archivo, el dispositivo te ofrecerá añadirlo a un calendario. Cada elemento lleva un identificador estable, así que al volver
            a importar en el mismo calendario lo normal es que se actualice en lugar de duplicarse; lo que hayas borrado en Aula no se quita solo.
            Consejo: usa un calendario aparte llamado «Aula».
          </p>
        </div>
      </Modal>
    </>
  );
}
