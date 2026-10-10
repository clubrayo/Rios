import { z } from "zod";
import { conPropietario } from "@/lib/portal/guardia";
import { exigirUuid, fallo, leerJson, ok } from "@/lib/portal/api";
import { obtenerCotizacion, registrarEvento, rpc } from "@/lib/portal/repo";
import { nombreArchivo, pdfDeCotizacion } from "@/lib/portal/servicio-cotizacion";
import { cuerpoCorreo, correoValido, proveedorCorreoConfigurado } from "@/lib/correo/proveedor";

const esquema = z
  .object({
    para: z.string().trim().max(254).refine(correoValido, "Correo de destino no válido."),
    asunto: z.string().trim().min(3).max(200),
    mensaje: z.string().trim().min(3).max(4000),
    confirmar: z.literal(true),
  })
  .strict();

/**
 * Envía el PDF por correo desde el servidor. Requiere confirmación explícita.
 * Solo si el proveedor confirma el envío se registra y se marca como enviada.
 */
export const POST = conPropietario<{ id: string }>(async ({ sb, usuario, req, params }) => {
  exigirUuid(params.id);
  const proveedor = proveedorCorreoConfigurado();
  if (!proveedor) return fallo(503, "El envío por correo no está configurado. Descarga el PDF y envíalo desde tu correo.");
  const d = esquema.safeParse(await leerJson(req, 10_000));
  if (!d.success) return fallo(400, d.error.issues[0]?.message ?? "Revisa los datos del correo y confirma el envío.");
  const cot = await obtenerCotizacion(sb, params.id);
  if (cot.estado === "borrador") return fallo(409, "Emite la cotización antes de enviarla.");
  if (cot.estado === "reemplazada") return fallo(409, "Esta revisión fue reemplazada; envía la revisión vigente.");
  const pdf = await pdfDeCotizacion(sb, cot);
  const firma = [cot.snapshot?.emisor.nombreFantasia, cot.snapshot?.emisor.telefono, cot.snapshot?.emisor.correos[0]].filter(Boolean).join("\n");
  const { texto, html } = cuerpoCorreo(d.data.mensaje, firma);
  const r = await proveedor.enviar({ para: d.data.para, asunto: d.data.asunto, texto, html, adjuntos: [{ nombre: nombreArchivo(cot), contenido: pdf.bytes }] });
  if (!r.ok) {
    await registrarEvento(sb, cot.id, usuario.id, "correo_fallido", { para: d.data.para, error: r.error.slice(0, 200) });
    return fallo(502, `El correo no se envió: ${r.error}`);
  }
  await registrarEvento(sb, cot.id, usuario.id, "correo_enviado", { para: d.data.para, proveedor: proveedor.nombre, id: r.id });
  if (cot.estado === "emitida") {
    await rpc(sb, "cambiar_estado_cotizacion", { p_id: cot.id, p_estado: "enviada", p_detalle: { canal: "correo", confirmado: true, para: d.data.para, proveedor_id: r.id } });
  }
  return ok({ id: r.id });
});
