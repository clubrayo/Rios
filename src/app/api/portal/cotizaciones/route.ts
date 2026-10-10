import { z } from "zod";
import { conPropietario } from "@/lib/portal/guardia";
import { fallo, leerJson, ok, UUID } from "@/lib/portal/api";
import { crearBorrador, obtenerDestinatario, type FilaSolicitud } from "@/lib/portal/repo";
import { BORRADOR_VACIO, type Borrador } from "@/lib/cotizacion-formal/esquema";
import { leerConfigCotizacion } from "@/lib/portal/repo";

const esquema = z.object({ empresaId: z.string().regex(UUID), solicitudId: z.string().regex(UUID).nullish() }).strict();

/** Crea un borrador para un cliente o contacto (opcionalmente desde una solicitud web). */
export const POST = conPropietario(async ({ sb, req }) => {
  const d = esquema.safeParse(await leerJson(req, 1000));
  if (!d.success) return fallo(400, "Selecciona un cliente o contacto.");
  const dest = await obtenerDestinatario(sb, d.data.empresaId);
  const conf = await leerConfigCotizacion(sb);
  const b: Borrador = { ...BORRADOR_VACIO, comuna: dest.comuna, direccion: dest.direccion, credito: dest.credito_autorizado, observaciones: conf.observaciones_defecto };
  if (d.data.solicitudId) {
    const { data: s } = await sb.from("solicitudes_cotizacion").select("*").eq("id", d.data.solicitudId).maybeSingle<FilaSolicitud>();
    if (!s || s.empresa_id !== dest.id) return fallo(400, "La solicitud no corresponde a este cliente.");
    const datos = s.datos as { comuna?: string; lineas?: { productoId: string; cantidad: number }[]; frecuencia?: Borrador["frecuencia"]; fechaEntrega?: string | null };
    b.comuna = datos.comuna ?? b.comuna;
    b.lineas = (datos.lineas ?? []).slice(0, 30).map((l) => ({ productoId: String(l.productoId), cantidad: Number(l.cantidad), precioUnitarioNeto: null, descuentoPorcentaje: 0 }));
    b.frecuencia = datos.frecuencia ?? "puntual";
    b.fechaEntrega = datos.fechaEntrega ?? null;
    await sb.from("solicitudes_cotizacion").update({ estado: "en_proceso" }).eq("id", s.id);
  }
  const { id } = await crearBorrador(sb, dest.id, b, null, d.data.solicitudId ?? null);
  return ok({ id }, 201);
});
