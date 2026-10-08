/**
 * Utilidades de fecha en hora de Chile continental (America/Santiago).
 * Funciones puras: reciben `ahora` explícito para que las pruebas sean deterministas.
 */

export const ZONA_CHILE = "America/Santiago";

export interface FechaLocal {
  fecha: string; // YYYY-MM-DD
  hora: number; // 0-23
  minuto: number;
  diaSemana: number; // 1 = lunes ... 7 = domingo (ISO)
}

const DIAS: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };

export function aLocal(instante: Date, zona = ZONA_CHILE): FechaLocal {
  const partes = new Intl.DateTimeFormat("en-US", {
    timeZone: zona,
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", weekday: "short", hourCycle: "h23",
  }).formatToParts(instante);
  const p = (t: string) => partes.find((x) => x.type === t)?.value ?? "";
  return {
    fecha: `${p("year")}-${p("month")}-${p("day")}`,
    hora: Number(p("hour")),
    minuto: Number(p("minute")),
    diaSemana: DIAS[p("weekday")] ?? 0,
  };
}

/** Suma días a una fecha de calendario YYYY-MM-DD (sin zona horaria). */
export function sumarDias(fecha: string, dias: number): string {
  const [y, m, d] = fecha.split("-").map(Number) as [number, number, number];
  const t = new Date(Date.UTC(y, m - 1, d + dias));
  return t.toISOString().slice(0, 10);
}

/** Día ISO de la semana (1 = lunes) de una fecha de calendario. */
export function diaSemanaDe(fecha: string): number {
  const [y, m, d] = fecha.split("-").map(Number) as [number, number, number];
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = domingo
  return dow === 0 ? 7 : dow;
}

export function esFechaValida(fecha: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return false;
  const [y, m, d] = fecha.split("-").map(Number) as [number, number, number];
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}
