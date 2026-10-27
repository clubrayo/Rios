import { conPropietario } from "@/lib/portal/guardia";
import { exigirUuid, fallo, leerJson, ok } from "@/lib/portal/api";
import { revisionComprobante } from "@/lib/portal/esquemas-operacion";
import { rpc } from "@/lib/reparto/repo";

/** Aprobar (con el monto verificado en la cuenta) o rechazar un comprobante. Subirlo nunca lo aprueba. */
export const POST = conPropietario<{ id: string }>(async ({ sb, req, params }) => {
  exigirUuid(params.id);
  const v = revisionComprobante.safeParse(await leerJson(req, 2_000));
  if (!v.success) return fallo(400, v.error.issues[0]?.message ?? "Datos no válidos.");
  await rpc(sb, "revisar_comprobante", { p_id: params.id, p_aprobar: v.data.aprobar, p_monto: v.data.aprobar ? v.data.monto : null, p_nota: v.data.nota ?? null });
  return ok();
});
