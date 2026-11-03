import { describirHorario, diasDe, type HorarioSemana } from "../chile/horario-semana";
import type { ReglasComerciales } from "../pricing/types";

/** "lunes a viernes de 08:30 a 17:30" (o la referencia general si no hay horario por día). */
export function textoHorarioEntrega(r: Pick<ReglasComerciales, "horarioEntrega" | "horaInicioEntrega" | "horaFinEntrega">): string {
  const h = (n: number) => `${String(n).padStart(2, "0")}:00`;
  return describirHorario(r.horarioEntrega) ?? `entre las ${h(r.horaInicioEntrega)} y las ${h(r.horaFinEntrega)}`;
}

export const conMayuscula = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/** "Sin atención ni reparto sábados, domingos ni feriados." según los días configurados. */
export function textoDiasSinReparto(h: HorarioSemana | null | undefined): string {
  const dias = h ? diasDe(h) : [];
  const sab = dias.length > 0 && !dias.includes(6);
  const dom = dias.length > 0 && !dias.includes(7);
  if (sab && dom) return "Sin atención ni reparto sábados, domingos ni feriados.";
  if (dom) return "Sin reparto domingos ni feriados.";
  return "Sin reparto en feriados.";
}
