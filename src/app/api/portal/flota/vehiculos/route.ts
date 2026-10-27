import { conPropietario } from "@/lib/portal/guardia";
import { fallo, leerJson, ok } from "@/lib/portal/api";
import { vehiculo } from "@/lib/portal/esquemas-operacion";
import { traducirError } from "@/lib/portal/repo";

export const POST = conPropietario(async ({ sb, req }) => {
  const v = vehiculo.safeParse(await leerJson(req, 2_000));
  if (!v.success) return fallo(400, v.error.issues[0]?.message ?? "Datos no válidos.");
  const r = await sb.from("vehiculos").insert({
    nombre: v.data.nombre, patente: v.data.patente || null, capacidad_unidades: v.data.capacidadUnidades,
    repartidor_id: v.data.repartidorId, activo: v.data.activo,
  }).select("id").single();
  const e = traducirError(r.error);
  if (e) throw e;
  return ok({ id: r.data!.id }, 201);
});
