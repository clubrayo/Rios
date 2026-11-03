import { z } from "zod";
import { conPropietario } from "@/lib/portal/guardia";
import { fallo, leerJson, ok } from "@/lib/portal/api";
import { rpc } from "@/lib/reparto/repo";

const esquema = z.object({
  nombre: z.string().trim().min(2, "Indica el nombre.").max(120),
  correo: z.string().trim().toLowerCase().email("Correo no válido.").max(254),
}).strict();

/**
 * Habilita a un vendedor (solo Mauricio). Si ya existe una cuenta confirmada con ese
 * correo, la vincula sin duplicarla; si no, la ficha queda pendiente de vincular.
 */
export const POST = conPropietario(async ({ sb, req }) => {
  const v = esquema.safeParse(await leerJson(req, 2_000));
  if (!v.success) return fallo(400, v.error.issues[0]?.message ?? "Datos no válidos.");
  const r = await rpc<{ id: string; vinculado: boolean; mensaje: string }>(sb, "habilitar_vendedor", { p_correo: v.data.correo, p_nombre: v.data.nombre });
  return ok({ ...r });
});
