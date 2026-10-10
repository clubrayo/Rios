import { z } from "zod";
import { conPropietario } from "@/lib/portal/guardia";
import { exigirUuid, fallo, leerJson, ok } from "@/lib/portal/api";
import { rpc } from "@/lib/portal/repo";

const esquema = z.discriminatedUnion("estado", [
  z.object({
    estado: z.literal("enviada"),
    canal: z.enum(["whatsapp", "correo", "presencial", "otro"]),
    confirmado: z.literal(true),
    nota: z.string().trim().max(300).nullish(),
  }).strict(),
  z.object({ estado: z.enum(["aceptada", "rechazada"]), nota: z.string().trim().max(300).nullish() }).strict(),
]);

/** Cambios de estado manuales. "Enviada" exige canal y confirmación explícita de Mauricio. */
export const POST = conPropietario<{ id: string }>(async ({ sb, req, params }) => {
  exigirUuid(params.id);
  const d = esquema.safeParse(await leerJson(req, 1000));
  if (!d.success) return fallo(400, "Para marcarla como enviada, indica el canal y confirma que la enviaste.");
  const detalle = d.data.estado === "enviada"
    ? { canal: d.data.canal, confirmado: true, nota: d.data.nota ?? null }
    : { nota: d.data.nota ?? null };
  await rpc(sb, "cambiar_estado_cotizacion", { p_id: params.id, p_estado: d.data.estado, p_detalle: detalle });
  return ok();
});
