import { esFechaValida, sumarDias } from "../chile/fecha";
import { AGRUPACIONES, rangoPorDefecto, type Agrupacion } from "./periodos";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface FiltrosVentas {
  agrupacion: Agrupacion;
  desde: string;
  hasta: string;
  vendedorId?: string;
}

/**
 * Lee los filtros de la URL. Valores no válidos vuelven al mes en curso; el rango se
 * limita a 3 años para acotar la consulta. El vendedor solo se acepta si es un UUID
 * (y, en la vista del vendedor, la página lo ignora: manda la sesión).
 */
export function leerFiltrosVentas(p: Record<string, string | undefined>, ahora = new Date()): FiltrosVentas {
  const def = rangoPorDefecto(ahora);
  let desde = p.desde && esFechaValida(p.desde) ? p.desde : def.desde;
  let hasta = p.hasta && esFechaValida(p.hasta) ? p.hasta : def.hasta;
  if (desde > hasta) [desde, hasta] = [hasta, desde];
  if (desde < sumarDias(hasta, -366 * 3)) desde = sumarDias(hasta, -366 * 3);
  const agrupacion = p.agrupar && p.agrupar in AGRUPACIONES ? (p.agrupar as Agrupacion) : "dia";
  return { agrupacion, desde, hasta, vendedorId: p.vendedor && UUID.test(p.vendedor) ? p.vendedor : undefined };
}
