import { z } from "zod";
import { conPropietario } from "@/lib/portal/guardia";
import { exigirUuid, fallo, leerJson, ok } from "@/lib/portal/api";
import { rpc } from "@/lib/portal/repo";

export const POST = conPropietario<{ id: string }>(async ({ sb, req, params }) => {
  exigirUuid(params.id);
  const d = z.object({ aprobar: z.boolean() }).strict().safeParse(await leerJson(req, 200));
  if (!d.success) return fallo(400, "Indica si apruebas o rechazas el vínculo.");
  await rpc(sb, "resolver_vinculo", { p_id: params.id, p_aprobar: d.data.aprobar });
  return ok();
});
