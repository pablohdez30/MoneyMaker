import { useEffect, useState } from 'react';
import { BedDouble, CalendarPlus, Gauge, Hourglass, RotateCcw, Timer, X } from 'lucide-react';
import { Banner, Button, Card, CardTitle, DateField, Field, NumberInput, Select, Switch, TimeField, cx } from '@/components/ui';
import { WEEKDAY_NAMES, capitalize, fmtDuration, fmtShort, isHHMM, timeToMin, todayISO } from '@/lib/dates';
import { defaultPlanner } from '@/state/defaults';
import { usePlanStale } from '@/state/plan';
import { useData } from '@/state/store';
import { confirmDialog, toast } from '@/state/ui';
import type { DayAvailability, ISODate, PlannerSettings } from '@/types';
import { DurationSelect } from './parts';
import { reorganize, setPlanner } from './planUtils';

const PACE_PRESETS = [
  { value: 0.75, label: 'Rápido: necesito menos tiempo del estimado (×0,75)' },
  { value: 1, label: 'Normal: el tiempo estimado de cada tema (×1)' },
  { value: 1.25, label: 'Tranquilo: algo más de tiempo por tema (×1,25)' },
  { value: 1.5, label: 'Lento: bastante más tiempo por tema (×1,5)' },
];

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

export function AvailabilityTab() {
  const planner = useData((s) => s.settings.planner);
  const stale = usePlanStale();
  const today = todayISO();
  const manual = planner.mode === 'manual';

  const weeklyTotal = [1, 2, 3, 4, 5, 6, 7].reduce((t, wd) => t + Math.min(planner.weekly[wd]?.minutes ?? 0, planner.maxDailyMin), 0);
  const studyDays = [1, 2, 3, 4, 5, 6, 7].filter((wd) => (planner.weekly[wd]?.minutes ?? 0) > 0).length;

  const setDay = (wd: number, patch: Partial<DayAvailability>) =>
    setPlanner({ weekly: { ...planner.weekly, [wd]: { ...planner.weekly[wd], ...patch } } });

  const reset = async () => {
    const ok = await confirmDialog({
      title: '¿Restablecer la disponibilidad?',
      message: 'Se volverán a poner los valores iniciales de horas, sesiones y repasos. Tus días de descanso y fechas especiales se borran.',
      confirmLabel: 'Restablecer',
      danger: true,
    });
    if (!ok) return;
    setPlanner({ ...defaultPlanner(), mode: planner.mode });
    toast('Disponibilidad restablecida.');
  };

  return (
    <div className="space-y-5">
      {manual && stale && (
        <Banner
          tone="warn"
          title="Hay cambios sin aplicar al plan"
          action={
            <Button size="sm" onClick={() => void reorganize()}>
              Reorganizar
            </Button>
          }
        >
          Estás en modo manual: los cambios de disponibilidad se aplican cuando reorganizas el plan.
        </Banner>
      )}

      <div className="grid gap-5 xl:grid-cols-2 xl:items-start">
        {/* Semana */}
        <Card>
          <CardTitle icon={<Hourglass />}>Tiempo de estudio por día</CardTitle>
          <p className="-mt-1 mb-3 text-[13px] text-muted">
            Cuánto puedes estudiar cada día de la semana y entre qué horas. Con 0 min el día cuenta como descanso.
          </p>
          <ul className="divide-y divide-line">
            {[1, 2, 3, 4, 5, 6, 7].map((wd) => (
              <WeekdayRow key={wd} weekday={wd} value={planner.weekly[wd]} maxDaily={planner.maxDailyMin} onChange={(patch) => setDay(wd, patch)} />
            ))}
          </ul>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-surface-2 px-3.5 py-3">
            <span className="text-[13px] text-muted">Total semanal</span>
            <span className="tabular text-sm font-semibold text-ink">
              {fmtDuration(weeklyTotal)} · {studyDays === 1 ? '1 día de estudio' : `${studyDays} días de estudio`}
            </span>
          </div>
        </Card>

        <div className="space-y-5">
          {/* Fechas concretas */}
          <Card>
            <CardTitle icon={<BedDouble />}>Días de descanso y fechas especiales</CardTitle>
            <RestDates planner={planner} today={today} />
            <div className="my-4 border-t border-line" />
            <Overrides planner={planner} today={today} />
          </Card>

          {/* Sesiones */}
          <Card>
            <CardTitle icon={<Timer />}>Sesiones</CardTitle>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Máximo al día" hint="Límite aunque el día tenga más horas.">
                <DurationSelect
                  ariaLabel="Máximo de estudio al día"
                  value={planner.maxDailyMin}
                  min={30}
                  max={720}
                  step={30}
                  onChange={(maxDailyMin) => setPlanner({ maxDailyMin })}
                />
              </Field>
              <Field label="Duración de sesión" hint="Bloques de estudio seguidos.">
                <DurationSelect
                  ariaLabel="Duración de cada sesión"
                  value={planner.sessionMin}
                  min={15}
                  max={180}
                  step={5}
                  onChange={(sessionMin) => setPlanner({ sessionMin })}
                />
              </Field>
              <Field label="Descanso" hint="Entre una sesión y la siguiente.">
                <DurationSelect
                  ariaLabel="Descanso entre sesiones"
                  value={planner.breakMin}
                  min={0}
                  max={60}
                  step={5}
                  zeroLabel="Sin descanso"
                  onChange={(breakMin) => setPlanner({ breakMin })}
                />
              </Field>
            </div>
          </Card>
        </div>
      </div>

      {/* Ritmo y repasos */}
      <Card>
        <CardTitle icon={<Gauge />}>Ritmo, repasos y prioridades</CardTitle>
        <div className="grid gap-x-6 gap-y-4 md:grid-cols-2">
          <PaceField planner={planner} />
          <Field label="Repaso general antes del examen" hint="Se reserva justo el último día antes de cada examen.">
            <DurationSelect
              ariaLabel="Repaso general antes del examen"
              value={planner.finalReviewMin}
              min={0}
              max={240}
              step={15}
              zeroLabel="Sin repaso general"
              onChange={(finalReviewMin) => setPlanner({ finalReviewMin })}
            />
          </Field>
          <Field label="Repaso de cada tema" hint="Porcentaje del tiempo de estudio del tema que se dedica después a repasarlo.">
            <PercentInput ariaLabel="Porcentaje de repaso" value={planner.reviewRatio} max={150} onChange={(reviewRatio) => setPlanner({ reviewRatio })} />
          </Field>
          <Field label="Ejercicios y práctica" hint="Porcentaje del tiempo total de estudio que se añade para hacer ejercicios.">
            <PercentInput
              ariaLabel="Porcentaje de ejercicios"
              value={planner.practiceRatio}
              max={150}
              onChange={(practiceRatio) => setPlanner({ practiceRatio })}
            />
          </Field>
        </div>
        <div className="mt-5 space-y-4 border-t border-line pt-4">
          <Switch
            checked={planner.mockExam}
            onChange={(mockExam) => setPlanner({ mockExam })}
            label="Simulacro de examen"
            description="Reserva un bloque para hacer un examen de prueba, a ser posible el día anterior al repaso general."
          />
          {planner.mockExam && (
            <Field label="Duración del simulacro" className="max-w-xs">
              <DurationSelect ariaLabel="Duración del simulacro" value={planner.mockMin} min={30} max={240} step={15} onChange={(mockMin) => setPlanner({ mockMin })} />
            </Field>
          )}
          <Switch
            checked={planner.prioritizeHard}
            onChange={(prioritizeHard) => setPlanner({ prioritizeHard })}
            label="Priorizar las asignaturas difíciles"
            description="Cada día se empieza por lo más difícil y, a igualdad de fecha, se atiende antes el examen más duro."
          />
          <Switch
            checked={planner.includeTasks}
            onChange={(includeTasks) => setPlanner({ includeTasks })}
            label="Incluir tareas con duración estimada"
            description="Las tareas con fecha límite y duración reciben sesiones de trabajo dentro del plan."
          />
        </div>
      </Card>

      <div className="flex justify-center">
        <Button variant="ghost" icon={<RotateCcw className="size-4" />} onClick={() => void reset()}>
          Restablecer valores iniciales
        </Button>
      </div>
    </div>
  );
}

/* ───────────── Día de la semana ───────────── */

function WeekdayRow({
  weekday,
  value,
  maxDaily,
  onChange,
}: {
  weekday: number;
  value: DayAvailability;
  maxDaily: number;
  onChange: (patch: Partial<DayAvailability>) => void;
}) {
  const [start, setStart] = useState<string | null>(value.start);
  const [end, setEnd] = useState<string | null>(value.end);
  useEffect(() => {
    setStart(value.start);
    setEnd(value.end);
  }, [value.start, value.end]);

  const valid = isHHMM(start) && isHHMM(end) && timeToMin(end) - timeToMin(start) >= 15;
  const commit = (s: string | null, e: string | null) => {
    setStart(s);
    setEnd(e);
    if (isHHMM(s) && isHHMM(e) && timeToMin(e) - timeToMin(s) >= 15) onChange({ start: s, end: e });
  };
  const rest = value.minutes === 0;
  const windowMin = timeToMin(value.end) - timeToMin(value.start);
  const name = capitalize(WEEKDAY_NAMES[weekday - 1]);

  let note: { text: string; tone: 'danger' | 'warn' } | null = null;
  if (!valid) note = { text: 'La hora de fin debe ser posterior a la de inicio.', tone: 'danger' };
  else if (!rest && value.minutes > windowMin) note = { text: `En esa franja solo caben ${fmtDuration(windowMin)}.`, tone: 'warn' };
  else if (!rest && value.minutes > maxDaily) note = { text: `Se limita al máximo diario (${fmtDuration(maxDaily)}).`, tone: 'warn' };

  return (
    <li className="py-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className={cx('w-24 shrink-0 text-sm font-medium', rest ? 'text-muted' : 'text-ink')}>{name}</span>
        <DurationSelect
          className="w-36 flex-1 sm:flex-none"
          ariaLabel={`Tiempo de estudio el ${WEEKDAY_NAMES[weekday - 1]}`}
          value={value.minutes}
          min={0}
          max={600}
          step={15}
          zeroLabel="Descanso"
          onChange={(minutes) => onChange({ minutes })}
        />
        <div className={cx('ml-auto flex items-center gap-2', rest && 'opacity-50')}>
          <span className="text-xs text-faint">de</span>
          <TimeField
            className="w-[7.5rem]"
            aria-label={`Inicio de la franja del ${WEEKDAY_NAMES[weekday - 1]}`}
            value={start}
            onChange={(v) => commit(v, end)}
            disabled={rest}
          />
          <span className="text-xs text-faint">a</span>
          <TimeField
            className="w-[7.5rem]"
            aria-label={`Fin de la franja del ${WEEKDAY_NAMES[weekday - 1]}`}
            value={end}
            onChange={(v) => commit(start, v)}
            disabled={rest}
          />
        </div>
      </div>
      {note && !rest && <p className={cx('mt-1.5 text-xs', note.tone === 'danger' ? 'text-danger' : 'text-warn')}>{note.text}</p>}
    </li>
  );
}

/* ───────────── Fechas de descanso ───────────── */

function RestDates({ planner, today }: { planner: PlannerSettings; today: ISODate }) {
  const [date, setDate] = useState<ISODate | null>(null);
  const dates = [...planner.restDates].filter((d) => d >= today).sort();
  const add = () => {
    if (!date) return;
    if (dates.includes(date)) {
      toast('Ese día ya está marcado como descanso.');
      return;
    }
    // Un día de descanso anula cualquier disponibilidad especial de esa fecha.
    const overrides = { ...planner.overrides };
    delete overrides[date];
    setPlanner({ restDates: [...dates, date].sort(), overrides });
    setDate(null);
  };
  return (
    <div>
      <p className="text-sm font-medium text-ink">Días de descanso</p>
      <p className="mt-0.5 text-[13px] text-muted">Fechas concretas en las que no quieres estudiar (un viaje, un cumpleaños…).</p>
      <div className="mt-2.5 flex gap-2">
        <DateField className="min-w-0 flex-1" value={date} onChange={setDate} min={today} placeholder="Elegir fecha" />
        <Button variant="soft" disabled={!date} onClick={add} icon={<CalendarPlus className="size-4" />}>
          Añadir
        </Button>
      </div>
      {dates.length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-1.5">
          {dates.map((d) => (
            <li key={d} className="inline-flex items-center gap-1 rounded-lg bg-surface-2 py-1 pl-2.5 pr-1 text-[13px] text-ink">
              {capitalize(fmtShort(d, today))}
              <button
                type="button"
                aria-label={`Quitar el descanso del ${fmtShort(d, today)}`}
                onClick={() => setPlanner({ restDates: dates.filter((x) => x !== d) })}
                className="flex size-7 items-center justify-center rounded-md text-faint hover:bg-surface-3 hover:text-ink"
              >
                <X className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Overrides({ planner, today }: { planner: PlannerSettings; today: ISODate }) {
  const [date, setDate] = useState<ISODate | null>(null);
  const [minutes, setMinutes] = useState(180);
  const entries = Object.entries(planner.overrides)
    .filter(([d]) => d >= today)
    .sort(([a], [b]) => a.localeCompare(b));
  const save = (next: [ISODate, number][]) => setPlanner({ overrides: Object.fromEntries(next) });
  const add = () => {
    if (!date) return;
    save([...entries.filter(([d]) => d !== date), [date, minutes]]);
    if (planner.restDates.includes(date)) setPlanner({ restDates: planner.restDates.filter((d) => d !== date) });
    setDate(null);
  };
  return (
    <div>
      <p className="text-sm font-medium text-ink">Disponibilidad especial</p>
      <p className="mt-0.5 text-[13px] text-muted">
        Un día concreto con más o menos tiempo del habitual (un festivo, una tarde ocupada…). Sustituye al valor semanal.
      </p>
      <div className="mt-2.5 grid grid-cols-[minmax(0,1fr)_auto] gap-2 sm:grid-cols-[minmax(0,1fr)_9rem_auto]">
        <DateField className="col-span-2 sm:col-span-1" value={date} onChange={setDate} min={today} placeholder="Elegir fecha" />
        <DurationSelect ariaLabel="Tiempo de estudio ese día" value={minutes} min={0} max={720} step={15} zeroLabel="Nada (0 min)" onChange={setMinutes} />
        <Button variant="soft" disabled={!date} onClick={add} icon={<CalendarPlus className="size-4" />}>
          Añadir
        </Button>
      </div>
      {entries.length > 0 && (
        <ul className="mt-3 divide-y divide-line">
          {entries.map(([d, min]) => (
            <li key={d} className="flex min-h-11 items-center gap-2 py-1 text-[13px]">
              <span className="min-w-0 flex-1 truncate text-ink">{capitalize(fmtShort(d, today))}</span>
              <span className="tabular text-muted">{min === 0 ? 'Sin estudio' : fmtDuration(Math.min(min, planner.maxDailyMin))}</span>
              <button
                type="button"
                aria-label={`Quitar la disponibilidad especial del ${fmtShort(d, today)}`}
                onClick={() => save(entries.filter(([x]) => x !== d))}
                className="flex size-9 items-center justify-center rounded-md text-faint hover:bg-surface-2 hover:text-ink"
              >
                <X className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ───────────── Ritmo y porcentajes ───────────── */

function PaceField({ planner }: { planner: PlannerSettings }) {
  const preset = PACE_PRESETS.find((p) => Math.abs(p.value - planner.paceFactor) < 0.001);
  const [custom, setCustom] = useState(!preset);
  return (
    <Field
      label="Tu ritmo de estudio"
      hint="Multiplica el tiempo estimado de cada tema: por encima de 1 vas más lento; por debajo, más rápido."
    >
      <Select
        aria-label="Ritmo de estudio"
        value={custom || !preset ? 'custom' : String(preset.value)}
        onChange={(e) => {
          if (e.target.value === 'custom') setCustom(true);
          else {
            setCustom(false);
            setPlanner({ paceFactor: Number(e.target.value) });
          }
        }}
      >
        {PACE_PRESETS.map((p) => (
          <option key={p.value} value={p.value}>
            {p.label}
          </option>
        ))}
        <option value="custom">Personalizado…</option>
      </Select>
      {(custom || !preset) && (
        <NumberInput
          className="mt-2 w-32"
          aria-label="Multiplicador de ritmo"
          value={planner.paceFactor}
          min={0.3}
          max={3}
          decimals={2}
          suffix="×"
          onChange={(n) => {
            if (n !== null && n >= 0.3 && n <= 3) setPlanner({ paceFactor: n });
          }}
        />
      )}
    </Field>
  );
}

function PercentInput({ value, onChange, max, ariaLabel }: { value: number; onChange: (ratio: number) => void; max: number; ariaLabel: string }) {
  return (
    <NumberInput
      className="w-32"
      aria-label={ariaLabel}
      value={Math.round(value * 100)}
      min={0}
      max={max}
      decimals={0}
      suffix="%"
      onChange={(n) => {
        if (n === null) return;
        onChange(clamp(Math.round(n), 0, max) / 100);
      }}
    />
  );
}
