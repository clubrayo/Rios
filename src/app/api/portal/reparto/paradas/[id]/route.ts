import { conPropietario } from "@/lib/portal/guardia";
import { exigirUuid, fallo, leerJson, ok } from "@/lib/portal/api";
import { accionParada } from "@/lib/portal/esquemas-operacion";
import { rpc } from "@/lib/reparto/repo";

/** Reasignar una parada pendiente a otra ruta o retirarla (vuelve a "pendiente de asignación"). */
export const POST = conPropietario<{ id: string }>(async ({ sb, req, params }) => {
  exigirUuid(params.id);
  const v = accionParada.safeParse(await leerJson(req, 2_000));
  if (!v.success) return fallo(400, "Datos no válidos.");
  if (v.data.accion === "mover") await rpc(sb, "mover_parada", { p_parada: params.id, p_ruta_destino: v.data.rutaId });
  else await rpc(sb, "retirar_parada", { p_parada: params.id, p_motivo: v.data.motivo ?? null });
  return ok();
});
