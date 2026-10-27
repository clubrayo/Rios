import { esquemaSeguimiento } from "@/lib/domicilio/esquema";
import { consultarSeguimiento } from "@/lib/domicilio/servicio";
import { ipCliente, responder, responderError } from "@/lib/domicilio/http";
import { leerJson } from "@/lib/portal/api";
import { crearLimitador } from "@/lib/limite";

const permitir = crearLimitador(30, 60_000);

/** Seguimiento del cliente: requiere el número y el token secreto del enlace. */
export async function POST(req: Request) {
  if (!permitir(ipCliente(req))) return responder({ ok: false, error: "Demasiadas consultas. Espera un minuto." }, 429);
  try {
    const v = esquemaSeguimiento.safeParse(await leerJson(req, 2_000));
    if (!v.success) return responder({ ok: false, error: "Enlace de seguimiento no válido." }, 400);
    const p = await consultarSeguimiento(v.data.numero.toUpperCase(), v.data.token);
    // Mismo mensaje si no existe o si el token no corresponde: no revela qué números existen.
    if (!p) return responder({ ok: false, error: "No encontramos un pedido con ese enlace." }, 404);
    return responder({ ok: true, pedido: p });
  } catch (e) {
    return responderError(e);
  }
}
