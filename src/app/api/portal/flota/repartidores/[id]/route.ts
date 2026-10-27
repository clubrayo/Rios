import { conPropietario } from "@/lib/portal/guardia";
import { exigirUuid, fallo, leerJson, ok } from "@/lib/portal/api";
import { repartidor } from "@/lib/portal/esquemas-operacion";
import { traducirError } from "@/lib/portal/repo";

/** Desactivar a un repartidor le quita el acceso a /reparto de inmediato (mi_repartidor exige activo). */
export const PUT = conPropietario<{ id: string }>(async ({ sb, req, params }) => {
  exigirUuid(params.id);
  const v = repartidor.safeParse(await leerJson(req, 2_000));
  if (!v.success) return fallo(400, v.error.issues[0]?.message ?? "Datos no válidos.");
  const r = await sb.from("repartidores").update({ nombre: v.data.nombre, telefono: v.data.telefono || null, activo: v.data.activo }).eq("id", params.id).select("id");
  const e = traducirError(r.error);
  if (e) throw e;
  if (!r.data?.length) return fallo(404, "No encontrado.");
  return ok();
});
