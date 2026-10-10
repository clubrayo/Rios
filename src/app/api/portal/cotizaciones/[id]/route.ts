import { z } from "zod";
import { conPropietario } from "@/lib/portal/guardia";
import { exigirUuid, fallo, leerJson, ok } from "@/lib/portal/api";
import { guardar, validarBorrador } from "@/lib/portal/servicio-cotizacion";
import { obtenerCotizacion, obtenerDestinatario, cargarEmisor } from "@/lib/portal/repo";
import { datosFaltantes } from "@/lib/cotizacion-formal/faltantes";

/** Guarda el borrador. Los montos se recalculan en el servidor; el navegador no envía totales. */
export const PUT = conPropietario<{ id: string }>(async ({ sb, req, params }) => {
  exigirUuid(params.id);
  const cuerpo = z.object({ borrador: z.unknown() }).strict().safeParse(await leerJson(req));
  if (!cuerpo.success) return fallo(400, "Formato no válido.");
  const v = validarBorrador(cuerpo.data.borrador);
  if (!v.ok) return fallo(400, v.errores[0]!.mensaje, { errores: v.errores });
  const { calculo } = await guardar(sb, params.id, v.borrador);
  const cot = await obtenerCotizacion(sb, params.id);
  const [dest, emisor] = await Promise.all([obtenerDestinatario(sb, cot.empresa_id), cargarEmisor(sb)]);
  return ok({ calculo, faltantes: datosFaltantes(dest, v.borrador, emisor) });
});
