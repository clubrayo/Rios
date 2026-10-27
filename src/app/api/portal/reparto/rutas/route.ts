import { conPropietario } from "@/lib/portal/guardia";
import { fallo, leerJson, ok } from "@/lib/portal/api";
import { crearRuta } from "@/lib/portal/esquemas-operacion";
import { rpc } from "@/lib/reparto/repo";

/** Crea (o devuelve, si ya existe) el manifiesto de un vehículo para una fecha. */
export const POST = conPropietario(async ({ sb, req }) => {
  const v = crearRuta.safeParse(await leerJson(req, 1_000));
  if (!v.success) return fallo(400, "Datos no válidos.");
  return ok({ id: await rpc<string>(sb, "crear_ruta", { p_fecha: v.data.fecha, p_vehiculo: v.data.vehiculoId }) }, 201);
});
