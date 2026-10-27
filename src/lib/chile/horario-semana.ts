/**
 * Horario semanal por día (reparto o atención). Claves ISO "1" (lunes) … "7" (domingo).
 * Mismo formato que las columnas jsonb `horario_reparto` y `horario_atencion_telefonica`.
 */
import { diaSemanaDe } from "./fecha";

export interface Ventana {
  inicio: string; // "HH:MM"
  fin: string;
}

export type HorarioSemana = Partial<Record<"1" | "2" | "3" | "4" | "5" | "6" | "7", Ventana>>;

const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const DIAS_LARGOS = ["", "lunes", "martes", "miércoles", "jueves", "viernes", "sábados", "domingos"];
const DIAS_CORTOS = ["", "lun", "mar", "mié", "jue", "vie", "sáb", "dom"];

export const minutosDe = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number) as [number, number];
  return h * 60 + m;
};

export function ventanaValida(v: Ventana | undefined | null): v is Ventana {
  return !!v && HORA.test(v.inicio) && HORA.test(v.fin) && minutosDe(v.fin) > minutosDe(v.inicio);
}

/** Días ISO con ventana, ordenados. */
export function diasDe(h: HorarioSemana | null | undefined): number[] {
  return Object.entries(h ?? {}).filter(([, v]) => ventanaValida(v)).map(([k]) => Number(k)).sort((a, b) => a - b);
}

export function ventanaDelDia(h: HorarioSemana | null | undefined, dia: number): Ventana | null {
  const v = h?.[String(dia) as keyof HorarioSemana];
  return ventanaValida(v) ? v : null;
}

export function ventanaDeFecha(h: HorarioSemana | null | undefined, fecha: string): Ventana | null {
  return ventanaDelDia(h, diaSemanaDe(fecha));
}

/** "lunes a viernes de 08:30 a 17:30 y sábados de 09:00 a 14:00". Null si no hay horario. */
export function describirHorario(h: HorarioSemana | null | undefined, corto = false): string | null {
  const dias = diasDe(h);
  if (!dias.length) return null;
  const nombres = corto ? DIAS_CORTOS : DIAS_LARGOS;
  // Agrupa días consecutivos con la misma ventana.
  const grupos: { desde: number; hasta: number; v: Ventana }[] = [];
  for (const d of dias) {
    const v = ventanaDelDia(h, d)!;
    const ult = grupos[grupos.length - 1];
    if (ult && ult.hasta === d - 1 && ult.v.inicio === v.inicio && ult.v.fin === v.fin) ult.hasta = d;
    else grupos.push({ desde: d, hasta: d, v });
  }
  const partes = grupos.map((g) => {
    const dTxt = g.desde === g.hasta ? nombres[g.desde]! : g.hasta === g.desde + 1 ? `${nombres[g.desde]} y ${nombres[g.hasta]}` : `${nombres[g.desde]} a ${nombres[g.hasta]}`;
    return corto ? `${dTxt} ${g.v.inicio}–${g.v.fin}` : `${dTxt} de ${g.v.inicio} a ${g.v.fin}`;
  });
  if (corto) return partes.join(" · ");
  return partes.length === 1 ? partes[0]! : `${partes.slice(0, -1).join(", ")} y ${partes[partes.length - 1]}`;
}
