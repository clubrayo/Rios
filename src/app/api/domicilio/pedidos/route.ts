import { esquemaPedidoDomicilio, erroresZod, TIEMPO_MINIMO_MS } from "@/lib/domicilio/esquema";
import { crearPedidoDomicilio } from "@/lib/domicilio/servicio";
import { ipCliente, responder, responderError } from "@/lib/domicilio/http";
import { leerJson } from "@/lib/portal/api";
import { crearLimitador } from "@/lib/limite";

// Por IP: 6 pedidos cada 10 minutos (la base agrega límites por teléfono y globales).
const permitir = crearLimitador(6, 10 * 60_000);

/**
 * Crea un pedido a domicilio sin cuenta. Todo se valida de nuevo en la base:
 * precios, despacho, totales, fecha, cobertura y límites anti-abuso.
 */
export async function POST(req: Request) {
  try {
    const cuerpo = await leerJson(req, 20_000);
    const v = esquemaPedidoDomicilio.safeParse(cuerpo);
    if (!v.success) return responder({ ok: false, errores: erroresZod(v.error) }, 400);
    // Campo trampa o envío instantáneo: se responde igual que un error genérico, sin guardar nada.
    if (v.data.sitioWeb || (v.data.abiertoMs !== undefined && v.data.abiertoMs < TIEMPO_MINIMO_MS)) {
      return responder({ ok: false, errores: [{ campo: "solicitud", mensaje: "No pudimos procesar el pedido. Revisa los datos e inténtalo de nuevo." }] }, 400);
    }
    if (!permitir(ipCliente(req))) {
      return responder({ ok: false, errores: [{ campo: "solicitud", mensaje: "Recibimos varios pedidos desde tu conexión. Espera unos minutos o escríbenos por WhatsApp." }] }, 429);
    }
    const r = await crearPedidoDomicilio(v.data);
    return responder({ ...r }, r.repetido ? 200 : 201);
  } catch (e) {
    return responderError(e);
  }
}
