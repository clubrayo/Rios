import { esquemaSeguimiento } from "@/lib/domicilio/esquema";
import { subirComprobantePublico } from "@/lib/domicilio/servicio";
import { MAX_COMPROBANTE_BYTES, tipoPorFirma } from "@/lib/domicilio/archivo";
import { ipCliente, responder, responderError } from "@/lib/domicilio/http";
import { crearLimitador } from "@/lib/limite";

const permitir = crearLimitador(10, 10 * 60_000);

/**
 * El cliente adjunta su comprobante. Queda PENDIENTE DE REVISIÓN: no confirma el pedido
 * ni marca el pago. El archivo se guarda en almacenamiento privado (solo lo ve quien
 * tiene el permiso de revisar pagos).
 */
export async function POST(req: Request) {
  if (!permitir(ipCliente(req))) return responder({ ok: false, error: "Demasiados intentos. Espera unos minutos." }, 429);
  if (Number(req.headers.get("content-length") ?? 0) > MAX_COMPROBANTE_BYTES + 100_000) {
    return responder({ ok: false, error: "El archivo debe pesar menos de 4 MB." }, 413);
  }
  try {
    const form = await req.formData();
    const v = esquemaSeguimiento.safeParse({ numero: form.get("numero"), token: form.get("token") });
    if (!v.success) return responder({ ok: false, error: "Enlace de seguimiento no válido." }, 400);
    const archivo = form.get("archivo");
    if (!(archivo instanceof Blob) || archivo.size === 0) return responder({ ok: false, error: "Adjunta el comprobante." }, 400);
    if (archivo.size > MAX_COMPROBANTE_BYTES) return responder({ ok: false, error: "El archivo debe pesar menos de 4 MB." }, 413);
    const bytes = new Uint8Array(await archivo.arrayBuffer());
    const tipo = tipoPorFirma(bytes);
    if (!tipo) return responder({ ok: false, error: "Formato no permitido. Sube una imagen JPG, PNG, WEBP o un PDF." }, 415);
    const montoTxt = String(form.get("monto") ?? "").replace(/\D/g, "");
    const monto = montoTxt ? Math.min(Number(montoTxt), 100_000_000) : null;
    const nombre = archivo instanceof File ? archivo.name : "comprobante";
    const r = await subirComprobantePublico({ numero: v.data.numero.toUpperCase(), token: v.data.token, nombre, tipo, contenido: bytes, monto });
    return responder({ ok: true, repetido: r.repetido, mensaje: "Comprobante recibido. Lo revisaremos y te avisaremos cuando el pedido quede confirmado." }, 201);
  } catch (e) {
    return responderError(e);
  }
}
