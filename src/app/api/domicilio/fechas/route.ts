import { fechasPublicas } from "@/lib/domicilio/servicio";
import { responder, responderError } from "@/lib/domicilio/http";

export const dynamic = "force-dynamic";

/** Fechas de entrega habilitadas según el calendario y la capacidad configurados. */
export async function GET() {
  try {
    return responder({ ok: true, fechas: await fechasPublicas() });
  } catch (e) {
    return responderError(e);
  }
}
