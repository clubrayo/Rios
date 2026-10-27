import { esquemaCotizarDomicilio, erroresZod } from "@/lib/domicilio/esquema";
import { cotizarDomicilio } from "@/lib/domicilio/servicio";
import { ipCliente, responder, responderError } from "@/lib/domicilio/http";
import { leerJson } from "@/lib/portal/api";
import { crearLimitador } from "@/lib/limite";

const permitir = crearLimitador(60, 60_000);

/** Total del pedido calculado en el servidor (precios del catálogo, despacho por comuna e IVA). */
export async function POST(req: Request) {
  if (!permitir(ipCliente(req))) return responder({ ok: false, errores: ["Demasiadas consultas. Espera un minuto."] }, 429);
  try {
    const v = esquemaCotizarDomicilio.safeParse(await leerJson(req, 10_000));
    if (!v.success) return responder({ ok: false, errores: erroresZod(v.error).map((x) => x.mensaje) }, 400);
    const r = await cotizarDomicilio(v.data.lineas, v.data.comuna);
    return responder(r as unknown as Record<string, unknown>, r.ok ? 200 : 422);
  } catch (e) {
    return responderError(e);
  }
}
