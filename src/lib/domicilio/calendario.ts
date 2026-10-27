/**
 * Calendario del negocio en TypeScript (réplica de las funciones SQL es_dia_operativo,
 * siguiente_dia_operativo, primera_fecha_entrega y fechas_disponibles).
 * Con base de datos manda SQL; esto se usa en modo DEMO y en las pruebas.
 * No asume lunes a viernes: usa los días configurados, los feriados y las fechas extra.
 */
import { aLocal, diaSemanaDe, sumarDias } from "../chile/fecha";
import { minutosDe, ventanaDeFecha, type HorarioSemana } from "../chile/horario-semana";
import type { FechaOfrecida } from "./tipos";

export interface Calendario {
  diasEntrega: number[]; // ISO 1 = lunes … 7 = domingo
  sinEntrega: string[]; // feriados y días sin reparto
  extra: string[]; // días con reparto aunque no sean habituales
  anticipacionHoras: number;
  /** Ventana de reparto por día: su hora de término es el corte para entregar ese día. */
  horario: HorarioSemana | null;
  /** Referencia general si un día no tiene ventana (p. ej. un día extra). */
  horaFinEntrega: number;
  zona: string;
}

/** Un feriado gana sobre cualquier otra regla. */
export function esDiaOperativo(fecha: string, c: Pick<Calendario, "diasEntrega" | "sinEntrega" | "extra">): boolean {
  if (c.sinEntrega.includes(fecha)) return false;
  return c.diasEntrega.includes(diaSemanaDe(fecha)) || c.extra.includes(fecha);
}

export function siguienteDiaOperativo(fecha: string, c: Pick<Calendario, "diasEntrega" | "sinEntrega" | "extra">): string | null {
  let d = fecha;
  for (let i = 0; i < 180; i++) {
    d = sumarDias(d, 1);
    if (esDiaOperativo(d, c)) return d;
  }
  return null;
}

export function hoyNegocio(ahora: Date, zona: string): string {
  return aLocal(ahora, zona).fecha;
}

export function primeraFechaEntrega(ahora: Date, c: Calendario): string | null {
  const listo = aLocal(new Date(ahora.getTime() + c.anticipacionHoras * 3_600_000), c.zona);
  const v = ventanaDeFecha(c.horario, listo.fecha);
  const fin = v ? minutosDe(v.fin) : c.horaFinEntrega * 60;
  const d = listo.hora * 60 + listo.minuto >= fin ? sumarDias(listo.fecha, 1) : listo.fecha;
  return esDiaOperativo(d, c) ? d : siguienteDiaOperativo(d, c);
}

/** Fechas que el formulario puede ofrecer (sin control de capacidad en modo DEMO). */
export function fechasDisponibles(ahora: Date, c: Calendario, diasReservaMax: number, cantidad = 21): FechaOfrecida[] {
  const limite = sumarDias(hoyNegocio(ahora, c.zona), diasReservaMax);
  const res: FechaOfrecida[] = [];
  let d = primeraFechaEntrega(ahora, c);
  while (d && d <= limite && res.length < Math.min(Math.max(cantidad, 1), 60)) {
    res.push({ fecha: d, disponible: true, motivo: null });
    d = siguienteDiaOperativo(d, c);
  }
  return res;
}
