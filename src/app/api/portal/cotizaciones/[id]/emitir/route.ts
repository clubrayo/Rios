import { z } from "zod";
import { conPropietario } from "@/lib/portal/guardia";
import { exigirUuid, fallo, leerJson, ok } from "@/lib/portal/api";
import { emitir } from "@/lib/portal/servicio-cotizacion";

export const POST = conPropietario<{ id: string }>(async ({ sb, req, params }) => {
  exigirUuid(params.id);
  const d = z.object({ confirmar: z.literal(true) }).strict().safeParse(await leerJson(req, 200));
  if (!d.success) return fallo(400, "Confirma la emisión.");
  const fila = await emitir(sb, params.id);
  return ok({ folio: fila.folio, revision: fila.revision, estado: fila.estado });
});
