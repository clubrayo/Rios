import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fallo, leerJson, ok } from "../portal/api";
import { cierreParada } from "../portal/esquemas-operacion";
import { rpc } from "./repo";

export async function cerrarParadaHttp(sb: SupabaseClient, paradaId: string, req: Request) {
  const v = cierreParada.safeParse(await leerJson(req, 4_000));
  if (!v.success) return fallo(400, v.error.issues[0]?.message ?? "Datos no válidos.");
  const c = v.data;
  const r = await rpc<{ ok: boolean; repetido: boolean; resultado: string; nuevaFecha?: string }>(sb, "cerrar_parada", {
    p_parada: paradaId,
    p_resultado: c.resultado,
    p_receptor: c.receptor ?? null,
    p_motivo: c.motivo ?? null,
    p_nueva_fecha: c.nuevaFecha ?? null,
    p_observaciones: c.observaciones ?? null,
    p_pago_declarado: c.pagoDeclarado ?? null,
    p_idempotency: c.idempotencyKey,
  });
  return ok({ cierre: r });
}
