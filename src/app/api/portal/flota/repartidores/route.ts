import { conPropietario } from "@/lib/portal/guardia";
import { fallo, leerJson, ok } from "@/lib/portal/api";
import { repartidor } from "@/lib/portal/esquemas-operacion";
import { traducirError } from "@/lib/portal/repo";

/** Crea la ficha del repartidor. El acceso se da después, vinculando su cuenta por correo. */
export const POST = conPropietario(async ({ sb, req }) => {
  const v = repartidor.safeParse(await leerJson(req, 2_000));
  if (!v.success) return fallo(400, v.error.issues[0]?.message ?? "Datos no válidos.");
  const r = await sb.from("repartidores").insert({ nombre: v.data.nombre, telefono: v.data.telefono || null, activo: v.data.activo }).select("id").single();
  const e = traducirError(r.error);
  if (e) throw e;
  return ok({ id: r.data!.id }, 201);
});
