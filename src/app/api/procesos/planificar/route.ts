import { z } from "zod";
import { esFechaValida } from "@/lib/chile/fecha";
import { clienteAnonimo } from "@/lib/supabase/servidor";
import { traducirError } from "@/lib/portal/repo";
import { secretoCoincide, secretoDeEncabezado } from "@/lib/reparto/proceso";
import { responder } from "@/lib/domicilio/http";

export const dynamic = "force-dynamic";

const cuerpo = z.object({ fecha: z.string().refine(esFechaValida).optional() }).strict();

/**
 * Disparo del proceso diario de planificación (00:30, America/Santiago) desde n8n u otro
 * programador. Autenticación de servidor: "Authorization: Bearer <PROCESO_PLANIFICACION_SECRETO>".
 * La base vuelve a verificar el mismo secreto (solo guarda su hash) y es idempotente:
 * repetir la llamada no duplica rutas ni paradas, y una ejecución simultánea queda "omitida".
 * Sin fecha, planifica el día de HOY en la hora del negocio.
 */
export async function POST(req: Request) {
  const secreto = secretoDeEncabezado(req.headers.get("authorization"));
  if (!secretoCoincide(secreto, process.env.PROCESO_PLANIFICACION_SECRETO)) {
    return responder({ ok: false, error: "No autorizado" }, 401);
  }
  const sb = clienteAnonimo();
  if (!sb) return responder({ ok: false, error: "La base de datos no está configurada." }, 503);
  let fecha: string | undefined;
  try {
    const texto = await req.text();
    const v = cuerpo.safeParse(texto ? JSON.parse(texto) : {});
    if (!v.success) return responder({ ok: false, error: "Cuerpo no válido. Usa {} o {\"fecha\":\"AAAA-MM-DD\"}." }, 400);
    fecha = v.data.fecha;
  } catch {
    return responder({ ok: false, error: "El cuerpo debe ser JSON." }, 400);
  }
  const r = await sb.rpc("ejecutar_planificacion_programada", { p_secreto: secreto, p_fecha: fecha ?? null });
  const e = traducirError(r.error);
  if (e) {
    console.error("[proceso planificar]", r.error);
    return responder({ ok: false, error: e.estado === 403 ? "No autorizado" : e.message }, e.estado === 403 ? 401 : e.estado);
  }
  return responder({ ok: true, resultado: r.data });
}
