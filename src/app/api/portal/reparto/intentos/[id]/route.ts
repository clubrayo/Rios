import { conPropietario } from "@/lib/portal/guardia";
import { exigirUuid, fallo, leerJson, ok } from "@/lib/portal/api";
import { revertirCierre } from "@/lib/portal/esquemas-operacion";
import { rpc } from "@/lib/reparto/repo";

/** Corrige (revierte) un cierre de entrega. Solo propietario o permiso expreso; queda auditado. */
export const POST = conPropietario<{ id: string }>(async ({ sb, req, params }) => {
  exigirUuid(params.id);
  const v = revertirCierre.safeParse(await leerJson(req, 2_000));
  if (!v.success) return fallo(400, v.error.issues[0]?.message ?? "Datos no válidos.");
  await rpc(sb, "revertir_cierre", { p_intento: params.id, p_motivo: v.data.motivo });
  return ok();
});
