/** Descarga de archivos: copia de seguridad (JSON), notas (CSV) y calendario (ICS). */
import { buildBackup } from './backup';
import { buildGradesCSV } from './csv';
import { toISO } from './dates';
import { buildICS, type IcsOptions } from './ics';
import { flushWrites, getData } from '@/state/store';
import type { ID } from '@/types';

/**
 * Entrega un archivo al usuario. En iPhone/iPad se usa la hoja de compartir del
 * sistema («Guardar en Archivos», «Añadir al calendario»…), porque las
 * descargas directas no funcionan bien en una app instalada. En el resto, una
 * descarga normal.
 */
export async function saveFile(filename: string, content: string | Blob, mime: string): Promise<void> {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mime });
  const touch = typeof navigator !== 'undefined' && navigator.maxTouchPoints > 1;
  if (touch && typeof navigator.share === 'function' && typeof navigator.canShare === 'function') {
    try {
      const file = new File([blob], filename, { type: mime });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: filename });
        return;
      }
    } catch (err) {
      // El usuario canceló la hoja de compartir: no hay que hacer nada más.
      if (err instanceof DOMException && err.name === 'AbortError') return;
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

const stamp = () => toISO(new Date());

/** Copia de seguridad completa en JSON. */
export async function exportBackupFile(includeFiles = true): Promise<void> {
  const backup = await buildBackup(includeFiles);
  await saveFile(`aula-copia-${stamp()}.json`, JSON.stringify(backup), 'application/json');
}

/** Notas en CSV (del curso indicado o de todos). */
export async function exportGradesCSV(courseId?: ID | null): Promise<void> {
  await flushWrites();
  // El BOM hace que Excel reconozca los acentos (UTF-8).
  await saveFile(`aula-notas-${stamp()}.csv`, '\uFEFF' + buildGradesCSV(getData(), courseId), 'text/csv;charset=utf-8');
}

/** Calendario en formato ICS (con los recordatorios como alarmas). */
export async function exportICS(opts: IcsOptions = {}): Promise<void> {
  await flushWrites();
  await saveFile(`aula-calendario-${stamp()}.ics`, buildICS(getData(), opts), 'text/calendar;charset=utf-8');
}
