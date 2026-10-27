import { z } from "zod";
import { conPropietario } from "@/lib/portal/guardia";
import { exigirUuid, fallo, leerJson, ok } from "@/lib/portal/api";
import { obtenerCotizacion, registrarEvento } from "@/lib/portal/repo";

/** Registra acciones del navegador que NO equivalen a un envío confirmado. */
const esquema = z.object({ tipo: z.enum(["pdf_compartido", "whatsapp_abierto"]), detalle: z.record(z.string().max(40), z.string().max(200)).optional() }).strict();

export const POST = conPropietario<{ id: string }>(async ({ sb, usuario, req, params }) => {
  exigirUuid(params.id);
  const d = esquema.safeParse(await leerJson(req, 2000));
  if (!d.success) return fallo(400, "Evento no válido.");
  const cot = await obtenerCotizacion(sb, params.id);
  await registrarEvento(sb, cot.id, usuario.id, d.data.tipo, d.data.detalle ?? {});
  return ok();
});
