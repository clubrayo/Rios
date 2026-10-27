import { conPropietario } from "@/lib/portal/guardia";
import { exigirUuid, fallo } from "@/lib/portal/api";
import { TIPOS_COMPROBANTE } from "@/lib/domicilio/archivo";

/** Archivo de un comprobante: solo con sesión y permiso (RLS); sin enlaces públicos ni caché. */
export const GET = conPropietario<{ id: string }>(async ({ sb, params }) => {
  exigirUuid(params.id);
  const { data, error } = await sb.from("comprobantes_pago").select("nombre_archivo, tipo_mime, contenido").eq("id", params.id).maybeSingle();
  if (error || !data) return fallo(404, "No encontrado.");
  const hex = String(data.contenido).replace(/^\\x/, "");
  const bytes = Buffer.from(hex, "hex");
  const tipo = (TIPOS_COMPROBANTE as readonly string[]).includes(data.tipo_mime) ? data.tipo_mime : "application/octet-stream";
  const nombre = String(data.nombre_archivo).replace(/[^A-Za-z0-9._-]/g, "_");
  return new Response(bytes, {
    headers: {
      "Content-Type": tipo,
      "Content-Disposition": `inline; filename="${nombre}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
    },
  });
});
