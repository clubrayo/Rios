import { z } from "zod";
import { conPropietario } from "@/lib/portal/guardia";
import { exigirUuid, fallo, leerJson, ok } from "@/lib/portal/api";
import { rpc } from "@/lib/reparto/repo";

const esquema = z.object({ accion: z.enum(["vincular", "activar", "desactivar"]) }).strict();

/** Vincular la cuenta (cuando ya se registró y confirmó su correo), activar o desactivar. */
export const POST = conPropietario<{ id: string }>(async ({ sb, req, params }) => {
  exigirUuid(params.id);
  const v = esquema.safeParse(await leerJson(req, 500));
  if (!v.success) return fallo(400, "Acción no válida.");
  if (v.data.accion === "vincular") {
    const r = await rpc<{ id: string; vinculado: boolean; mensaje: string }>(sb, "vincular_vendedor", { p_vendedor: params.id });
    return ok({ ...r });
  }
  await rpc(sb, "cambiar_estado_vendedor", { p_vendedor: params.id, p_activo: v.data.accion === "activar" });
  return ok();
});
