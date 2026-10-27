import { conRepartidor } from "@/lib/portal/guardia";
import { exigirUuid } from "@/lib/portal/api";
import { cerrarParadaHttp } from "@/lib/reparto/cierre";

/**
 * Cierre de una parada desde el celular del repartidor. La base exige que la ruta sea suya y
 * esté en reparto, impide un segundo ENTREGADO y, con la misma clave, devuelve el cierre ya
 * guardado (reintento tras perder la conexión) sin duplicarlo.
 */
export const POST = conRepartidor<{ id: string }>(async ({ sb, req, params }) => {
  exigirUuid(params.id);
  return cerrarParadaHttp(sb, params.id, req);
});
