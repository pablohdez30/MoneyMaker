import { useEffect, useState } from 'react';
import { todayISO } from '@/lib/dates';
import type { ISODate } from '@/types';

/** Fecha de hoy; se actualiza sola al cambiar de día o al volver a la app. */
export function useToday(): ISODate {
  const [today, setToday] = useState<ISODate>(todayISO());
  useEffect(() => {
    const check = () => setToday((prev) => (prev === todayISO() ? prev : todayISO()));
    const timer = setInterval(check, 60_000);
    document.addEventListener('visibilitychange', check);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, []);
  return today;
}

/** Hora del día, para el saludo. Cambia como mucho una vez por minuto. */
export function useHour(): number {
  const [hour, setHour] = useState(() => new Date().getHours());
  useEffect(() => {
    const check = () => setHour(new Date().getHours());
    const timer = setInterval(check, 60_000);
    document.addEventListener('visibilitychange', check);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, []);
  return hour;
}
