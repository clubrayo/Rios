import { z } from "zod";
import { conPropietario } from "@/lib/portal/guardia";
import { fallo, leerJson, ok } from "@/lib/portal/api";
import { rpc } from "@/lib/reparto/repo";

const esquema = z.object({
  porcentaje: z.number().min(0).max(100),
  base: z.enum(["neto_total", "neto_productos", "total"]),
  baseConfirmada: z.boolean(),
  nota: z.string().trim().max(500).optional(),
}).strict();

/** Tasa y base de la comisión (solo Mauricio). Aplica a pedidos nuevos; los cargados conservan la suya. */
export const PUT = conPropietario(async ({ sb, req }) => {
  const v = esquema.safeParse(await leerJson(req, 2_000));
  if (!v.success) return fallo(400, "Revisa el porcentaje y la base.");
  await rpc(sb, "configurar_comisiones", {
    p_tasa: Math.round(v.data.porcentaje * 100) / 10_000, p_base: v.data.base, p_base_confirmada: v.data.baseConfirmada, p_nota: v.data.nota ?? null,
  });
  return ok();
});
