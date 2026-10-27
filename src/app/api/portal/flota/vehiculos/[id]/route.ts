import { conPropietario } from "@/lib/portal/guardia";
import { exigirUuid, fallo, leerJson, ok } from "@/lib/portal/api";
import { vehiculo } from "@/lib/portal/esquemas-operacion";
import { traducirError } from "@/lib/portal/repo";

/** Los vehículos no se borran (tienen rutas históricas): se desactivan. */
export const PUT = conPropietario<{ id: string }>(async ({ sb, req, params }) => {
  exigirUuid(params.id);
  const v = vehiculo.safeParse(await leerJson(req, 2_000));
  if (!v.success) return fallo(400, v.error.issues[0]?.message ?? "Datos no válidos.");
  const r = await sb.from("vehiculos").update({
    nombre: v.data.nombre, patente: v.data.patente || null, capacidad_unidades: v.data.capacidadUnidades,
    repartidor_id: v.data.repartidorId, activo: v.data.activo,
  }).eq("id", params.id).select("id");
  const e = traducirError(r.error);
  if (e) throw e;
  if (!r.data?.length) return fallo(404, "No encontrado.");
  return ok();
});
