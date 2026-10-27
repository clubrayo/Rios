import { conPropietario } from "@/lib/portal/guardia";
import { fallo, leerJson, ok } from "@/lib/portal/api";
import { planificar } from "@/lib/portal/esquemas-operacion";
import { rpc } from "@/lib/reparto/repo";

/** Ejecución manual del proceso de planificación (el mismo de las 00:30; idempotente). */
export const POST = conPropietario(async ({ sb, req }) => {
  const v = planificar.safeParse(await leerJson(req, 1_000));
  if (!v.success) return fallo(400, "Fecha no válida.");
  return ok({ resultado: await rpc(sb, "planificar_reparto", { p_fecha: v.data.fecha }) });
});
