import { conPropietario } from "@/lib/portal/guardia";
import { exigirUuid } from "@/lib/portal/api";
import { cerrarParadaHttp } from "@/lib/reparto/cierre";

/** El propietario registra un cierre en nombre del repartidor (p. ej. si informó por teléfono). */
export const POST = conPropietario<{ id: string }>(async ({ sb, req, params }) => {
  exigirUuid(params.id);
  return cerrarParadaHttp(sb, params.id, req);
});
