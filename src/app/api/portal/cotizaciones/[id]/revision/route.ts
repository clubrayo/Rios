import { conPropietario } from "@/lib/portal/guardia";
import { exigirUuid, ok } from "@/lib/portal/api";
import { rpc, type FilaCotizacion } from "@/lib/portal/repo";

/** Corrige una cotización emitida creando una revisión en borrador (mismo folio, revisión siguiente). */
export const POST = conPropietario<{ id: string }>(async ({ sb, params }) => {
  exigirUuid(params.id);
  const n = await rpc<FilaCotizacion>(sb, "crear_revision", { p_id: params.id });
  return ok({ id: n.id, revision: n.revision }, 201);
});
