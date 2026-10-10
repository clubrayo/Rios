import { z } from "zod";
import { conPropietario } from "@/lib/portal/guardia";
import { exigirUuid, fallo, leerJson, ok } from "@/lib/portal/api";
import { traducirError } from "@/lib/portal/repo";

export const POST = conPropietario<{ id: string }>(async ({ sb, req, params }) => {
  exigirUuid(params.id);
  const d = z.object({ estado: z.enum(["descartada", "pendiente"]) }).strict().safeParse(await leerJson(req, 200));
  if (!d.success) return fallo(400, "Estado no válido.");
  const r = await sb.from("solicitudes_cotizacion").update({ estado: d.data.estado }).eq("id", params.id);
  const err = traducirError(r.error);
  if (err) throw err;
  return ok();
});
