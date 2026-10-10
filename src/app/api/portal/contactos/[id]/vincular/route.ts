import { z } from "zod";
import { conPropietario } from "@/lib/portal/guardia";
import { exigirUuid, fallo, leerJson, ok } from "@/lib/portal/api";
import { rpc } from "@/lib/portal/repo";

/** Vincula a este contacto la cuenta web que se registró con un correo (conserva su historial). */
export const POST = conPropietario<{ id: string }>(async ({ sb, req, params }) => {
  exigirUuid(params.id);
  const d = z.object({ correo: z.string().trim().email().max(254) }).strict().safeParse(await leerJson(req, 1000));
  if (!d.success) return fallo(400, "Indica un correo válido.");
  await rpc(sb, "vincular_cuenta", { p_empresa: params.id, p_correo: d.data.correo });
  return ok();
});
