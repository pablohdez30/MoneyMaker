import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowDown, ArrowUp, Check, Plus, Trash2 } from 'lucide-react';
import { Badge, Banner, Button, DateField, Field, IconButton, NumberInput, Segmented, Select, Switch } from '@/components/ui';
import { snapshotCreate } from '@/db/db';
import { applyRounding } from '@/lib/grades';
import { approxEq, fmtNum, sum } from '@/lib/format';
import { deleteCourse, saveCourse, setActiveCourse } from '@/state/actions';
import { academicYearFor, newCourse, newPeriod } from '@/state/defaults';
import { useActiveCourse } from '@/state/selectors';
import { flushWrites, useData } from '@/state/store';
import { confirmDialog, toast } from '@/state/ui';
import type { Course, Period, RoundingMode } from '@/types';
import { CommitInput, Row, Section } from './common';
import { applyPeriodWeights, rescaleCourse } from './rescale';

const ROUNDING: { value: RoundingMode; label: string; hint: string }[] = [
  { value: 'none', label: 'Sin redondeo', hint: 'Se calcula con todos los decimales; solo se recorta al mostrar.' },
  { value: 'half_up', label: 'Al más cercano (el 5 sube)', hint: '4,95 → 5,0 · 6,44 → 6,4' },
  { value: 'half_even', label: 'Al par más cercano (bancario)', hint: '6,45 → 6,4 · 6,55 → 6,6' },
  { value: 'floor', label: 'Hacia abajo (truncar)', hint: '4,99 → 4,9' },
  { value: 'ceil', label: 'Hacia arriba', hint: '4,91 → 5,0' },
];

export function CourseSection() {
  const course = useActiveCourse();
  const courses = useData((s) => s.courses);
  const subjects = useData((s) => s.subjects);
  const grades = useData((s) => s.grades);
  const [scaleDraft, setScaleDraft] = useState<number | null>(course?.scaleMax ?? 10);

  useEffect(() => setScaleDraft(course?.scaleMax ?? 10), [course?.id, course?.scaleMax]);

  if (!course) return <Banner tone="warn">No hay ningún curso. Recarga la app para crear uno por defecto.</Banner>;

  const update = (patch: Partial<Course>) => saveCourse({ ...course, ...patch });
  const updatePeriod = (id: string, patch: Partial<Period>) =>
    update({ periods: course.periods.map((p) => (p.id === id ? { ...p, ...patch } : p)) });
  const courseSubjects = subjects.filter((s) => s.courseId === course.id);
  const subjectIds = new Set(courseSubjects.map((s) => s.id));
  const regular = course.periods.filter((p) => p.kind === 'regular');
  const weightSum = sum(regular.map((p) => p.defaultWeight));
  const weightsOk = approxEq(weightSum, 100, 0.011);
  const sorted = [...courses].sort((a, b) => b.startDate.localeCompare(a.startDate));
  const sample = 6.45 * (course.scaleMax / 10);

  const addCourse = () => {
    // El curso siguiente al más reciente.
    const lastStart = sorted[0]?.startDate ?? academicYearFor().start;
    const year = academicYearFor(`${Number(lastStart.slice(0, 4)) + 1}-10-01`);
    const base = newCourse({
      name: year.name,
      startDate: year.start,
      endDate: year.end,
      scaleMax: course.scaleMax,
      passMark: course.passMark,
      rounding: { ...course.rounding },
      periods: course.periods.map((p) => newPeriod(p.name, p.kind, p.defaultWeight)),
    });
    saveCourse(base);
    setActiveCourse(base.id);
    toast(`Curso «${base.name}» creado. Ahora es el curso activo.`, { type: 'success' });
  };

  const removeCourse = async () => {
    if (courses.length <= 1) return;
    const n = courseSubjects.length;
    const ok = await confirmDialog({
      title: `¿Eliminar «${course.name}»?`,
      message:
        n > 0
          ? `Se eliminarán sus ${n} asignaturas con todas sus notas, exámenes y sesiones pendientes. Antes se guarda una copia automática en este dispositivo: podrás recuperarla en Datos y copias.`
          : 'El curso no tiene asignaturas.',
      confirmLabel: 'Eliminar curso',
      danger: true,
    });
    if (!ok) return;
    try {
      await flushWrites();
      await snapshotCreate(`Antes de eliminar «${course.name}»`);
    } catch {
      /* sin copia automática: se continúa igualmente, el usuario ya ha confirmado */
    }
    if (deleteCourse(course.id)) toast('Curso eliminado.', { type: 'success' });
  };

  const removePeriod = async (p: Period) => {
    const affected = grades.filter((g) => g.periodId === p.id && subjectIds.has(g.subjectId)).length;
    const ok = await confirmDialog({
      title: `¿Eliminar «${p.name}»?`,
      message:
        affected > 0
          ? `Se eliminarán también las ${affected} notas registradas en esta evaluación (en todas las asignaturas del curso).`
          : 'No hay notas registradas en esta evaluación.',
      confirmLabel: 'Eliminar',
      danger: true,
    });
    if (ok) update({ periods: course.periods.filter((x) => x.id !== p.id) });
  };

  const movePeriod = (index: number, dir: -1 | 1) => {
    const next = [...course.periods];
    const j = index + dir;
    if (j < 0 || j >= next.length) return;
    [next[index], next[j]] = [next[j], next[index]];
    update({ periods: next });
  };

  const applyScale = async () => {
    if (scaleDraft === null || !(scaleDraft > 0) || scaleDraft === course.scaleMax) return;
    const ok = await confirmDialog({
      title: `¿Cambiar la escala a 0–${fmtNum(scaleDraft, 2, true)}?`,
      message:
        'El aprobado, los objetivos de nota, los mínimos y los topes se convertirán a la nueva escala en la misma proporción. Las notas ya registradas no cambian: cada una conserva su nota máxima.',
      confirmLabel: 'Cambiar escala',
    });
    if (ok) {
      rescaleCourse(course, scaleDraft);
      toast('Escala actualizada.', { type: 'success' });
    } else {
      setScaleDraft(course.scaleMax);
    }
  };

  return (
    <>
      <Section
        title="Curso académico"
        description="Las asignaturas, las notas y las estadísticas se organizan por curso. Puedes tener varios y cambiar de uno a otro."
        action={
          <Button size="sm" icon={<Plus className="size-4" />} onClick={addCourse}>
            Nuevo curso
          </Button>
        }
      >
        {sorted.length > 1 && (
          <div className="mb-4 space-y-1.5">
            {sorted.map((c) => {
              const active = c.id === course.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setActiveCourse(c.id)}
                  className={`flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left text-sm transition ${
                    active ? 'border-accent bg-accent/8 text-ink' : 'border-line text-ink hover:bg-surface-2'
                  }`}
                >
                  <span className="min-w-0 flex-1 truncate font-medium">{c.name}</span>
                  <span className="shrink-0 text-xs text-muted">
                    {subjects.filter((s) => s.courseId === c.id).length} asignaturas
                  </span>
                  {active && (
                    <Badge tone="accent">
                      <Check className="size-3" /> Activo
                    </Badge>
                  )}
                </button>
              );
            })}
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Nombre" className="sm:col-span-3">
            <CommitInput value={course.name} onCommit={(name) => update({ name })} required maxLength={60} />
          </Field>
          <Field label="Empieza">
            <DateField value={course.startDate} clearable={false} onChange={(d) => d && update({ startDate: d, endDate: d > course.endDate ? d : course.endDate })} />
          </Field>
          <Field label="Termina" hint="Las clases del horario se muestran en el calendario entre estas fechas.">
            <DateField value={course.endDate} clearable={false} min={course.startDate} onChange={(d) => d && d >= course.startDate && update({ endDate: d })} />
          </Field>
        </div>
        {courses.length > 1 && (
          <div className="mt-4 border-t border-line pt-3">
            <Button variant="danger" size="sm" icon={<Trash2 className="size-4" />} onClick={() => void removeCourse()}>
              Eliminar este curso
            </Button>
          </div>
        )}
      </Section>

      <Section title="Escala de notas y aprobado">
        <Row label="Nota máxima" description="10 en España; usa 20, 100, 4… si tu centro califica con otra escala." stack>
          <div className="flex items-center gap-2">
            <NumberInput value={scaleDraft} onChange={setScaleDraft} min={1} max={1000} decimals={1} className="w-24" aria-label="Nota máxima" />
            {scaleDraft !== null && scaleDraft > 0 && scaleDraft !== course.scaleMax && (
              <Button size="sm" variant="primary" onClick={() => void applyScale()}>
                Aplicar
              </Button>
            )}
          </div>
        </Row>
        <Row label="Nota para aprobar" stack>
          <NumberInput
            value={course.passMark}
            onChange={(n) => n !== null && n >= 0 && n <= course.scaleMax && update({ passMark: n })}
            min={0}
            max={course.scaleMax}
            className="w-24"
            aria-label="Nota para aprobar"
          />
        </Row>
      </Section>

      <Section
        title="Redondeo y decimales"
        description="Afecta a cómo se calculan y se muestran las medias. Con «Sin redondeo» nunca se gana ni se pierde una décima por el camino."
      >
        <Row label="Método de redondeo" description={ROUNDING.find((r) => r.value === course.rounding.mode)?.hint} stack>
          <Select
            value={course.rounding.mode}
            onChange={(e) => update({ rounding: { ...course.rounding, mode: e.target.value as RoundingMode } })}
            className="sm:w-64"
            aria-label="Método de redondeo"
          >
            {ROUNDING.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </Select>
        </Row>
        <Row label="Decimales" stack>
          <Segmented
            ariaLabel="Decimales"
            value={String(course.rounding.decimals) as '0' | '1' | '2'}
            onChange={(v) => update({ rounding: { ...course.rounding, decimals: Number(v) as 0 | 1 | 2 } })}
            options={[
              { value: '0', label: '0' },
              { value: '1', label: '1' },
              { value: '2', label: '2' },
            ]}
          />
        </Row>
        <Row
          label="Redondear cada evaluación antes de la nota final"
          description="Actívalo si en tu centro la nota del boletín (ya redondeada) es la que hace media para la nota final."
        >
          <Switch
            checked={course.rounding.roundPeriods}
            onChange={(roundPeriods) => update({ rounding: { ...course.rounding, roundPeriods } })}
            disabled={course.rounding.mode === 'none'}
          />
        </Row>
        <p className="mt-3 rounded-xl bg-surface-2 px-3 py-2 text-xs text-muted">
          Ejemplo: una media de {fmtNum(sample, 3, true)} se muestra como{' '}
          <strong className="text-ink">{fmtNum(applyRounding(sample, course.rounding), course.rounding.decimals)}</strong>.
        </p>
      </Section>

      <Section
        title="Evaluaciones"
        description="Trimestres, cuatrimestres o parciales del curso, y la evaluación final u ordinaria. El peso es el que se propone a las asignaturas nuevas; cada asignatura puede tener el suyo en Notas → Criterios."
        action={
          <Button
            size="sm"
            icon={<Plus className="size-4" />}
            onClick={() => {
              const n = regular.length + 1;
              // Se inserta antes de la evaluación final, si la hay.
              const finals = course.periods.filter((p) => p.kind === 'final');
              update({ periods: [...regular, newPeriod(`${n}.ª evaluación`, 'regular', 0), ...finals] });
            }}
          >
            Añadir
          </Button>
        }
      >
        <div className="space-y-3">
          {course.periods.map((p, i) => (
            <div key={p.id} className="rounded-xl border border-line p-3">
              <div className="flex items-center gap-2">
                <CommitInput
                  value={p.name}
                  onCommit={(name) => updatePeriod(p.id, { name })}
                  required
                  maxLength={40}
                  aria-label="Nombre de la evaluación"
                  className="min-w-0 flex-1 font-medium"
                />
                <IconButton label="Subir" size="sm" disabled={i === 0} onClick={() => movePeriod(i, -1)}>
                  <ArrowUp className="size-4" />
                </IconButton>
                <IconButton label="Bajar" size="sm" disabled={i === course.periods.length - 1} onClick={() => movePeriod(i, 1)}>
                  <ArrowDown className="size-4" />
                </IconButton>
                <IconButton
                  label="Eliminar evaluación"
                  size="sm"
                  variant="danger"
                  disabled={course.periods.length <= 1}
                  onClick={() => void removePeriod(p)}
                >
                  <Trash2 className="size-4" />
                </IconButton>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Field label="Tipo">
                  <Select value={p.kind} onChange={(e) => updatePeriod(p.id, { kind: e.target.value as Period['kind'] })}>
                    <option value="regular">Evaluación</option>
                    <option value="final">Final / ordinaria</option>
                  </Select>
                </Field>
                <Field label={p.kind === 'final' ? 'Peso (si pondera)' : 'Peso en el curso'}>
                  <NumberInput
                    value={p.defaultWeight}
                    onChange={(n) => updatePeriod(p.id, { defaultWeight: n === null ? 0 : Math.max(0, Math.min(100, n)) })}
                    min={0}
                    max={100}
                    suffix="%"
                  />
                </Field>
                <Field label="Empieza">
                  <DateField value={p.startDate} onChange={(d) => updatePeriod(p.id, { startDate: d })} clearable placeholder="Opcional" />
                </Field>
                <Field label="Termina">
                  <DateField value={p.endDate} min={p.startDate} onChange={(d) => updatePeriod(p.id, { endDate: d })} clearable placeholder="Opcional" />
                </Field>
              </div>
              {p.kind === 'final' && (
                <p className="mt-2 text-xs text-muted">
                  Por defecto, la nota de la evaluación final sustituye a la media del curso si es mayor. Se cambia por asignatura en Notas →
                  Criterios.
                </p>
              )}
            </div>
          ))}
        </div>

        {regular.length > 0 && (
          <div className="mt-4">
            {weightsOk ? (
              <p className="text-xs text-ok">Los pesos de las evaluaciones suman 100 %.</p>
            ) : (
              <Banner tone="warn" title={`Los pesos de las evaluaciones suman ${fmtNum(weightSum, 2, true)} %`}>
                Deberían sumar 100 %. Mientras tanto, la nota final se calcula repartiendo los pesos en proporción.
              </Banner>
            )}
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                onClick={() => {
                  const even = Math.floor((100 / regular.length) * 100) / 100;
                  const periods = course.periods.map((p) => {
                    if (p.kind !== 'regular') return p;
                    const last = regular[regular.length - 1].id === p.id;
                    return { ...p, defaultWeight: last ? Math.round((100 - even * (regular.length - 1)) * 100) / 100 : even };
                  });
                  update({ periods });
                }}
              >
                Repartir a partes iguales
              </Button>
              {courseSubjects.length > 0 && (
                <Button
                  size="sm"
                  onClick={async () => {
                    const ok = await confirmDialog({
                      title: '¿Aplicar estos pesos a todas las asignaturas?',
                      message: `Se cambiará el peso de cada evaluación en las ${courseSubjects.length} asignaturas del curso. Las categorías y las notas no se tocan.`,
                      confirmLabel: 'Aplicar',
                    });
                    if (!ok) return;
                    const n = applyPeriodWeights(course);
                    toast(n > 0 ? `Pesos aplicados a ${n} asignaturas.` : 'Todas las asignaturas tenían ya estos pesos.', { type: 'success' });
                  }}
                >
                  Aplicar a todas las asignaturas
                </Button>
              )}
            </div>
          </div>
        )}
        <p className="mt-4 text-xs text-muted">
          Las categorías (exámenes, trabajos…), sus porcentajes, los mínimos y las recuperaciones se configuran por asignatura en{' '}
          <Link to="/notas" className="font-medium text-accent hover:underline">
            Notas
          </Link>
          .
        </p>
      </Section>
    </>
  );
}
