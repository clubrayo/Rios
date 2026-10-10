import { conPropietario } from "@/lib/portal/guardia";
import { exigirUuid } from "@/lib/portal/api";
import { obtenerCotizacion, registrarEvento } from "@/lib/portal/repo";
import { nombreArchivo, pdfDeCotizacion } from "@/lib/portal/servicio-cotizacion";

/**
 * PDF protegido: solo el propietario con sesión. No se guarda en un almacenamiento
 * público ni se generan enlaces permanentes; se genera en cada solicitud.
 * ?descargar=1 registra una descarga; sin el parámetro, una vista previa.
 */
export const GET = conPropietario<{ id: string }>(async ({ sb, usuario, req, params }) => {
  exigirUuid(params.id);
  const cot = await obtenerCotizacion(sb, params.id);
  const pdf = await pdfDeCotizacion(sb, cot);
  const descargar = new URL(req.url).searchParams.get("descargar") === "1";
  await registrarEvento(sb, cot.id, usuario.id, descargar ? "pdf_descargado" : "pdf_previsualizado", { revision: cot.revision, borrador: cot.estado === "borrador" });
  const nombre = nombreArchivo(cot);
  return new Response(Buffer.from(pdf.bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${descargar ? "attachment" : "inline"}; filename="${nombre}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
});
