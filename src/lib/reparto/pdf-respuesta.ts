import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { generarPdfManifiesto } from "../pdf/manifiesto";
import { cargarManifiesto } from "./repo";

/** PDF del manifiesto generado en cada solicitud (sin enlaces permanentes ni caché). */
export async function respuestaPdfManifiesto(sb: SupabaseClient, rutaId: string, descargar: boolean) {
  const m = await cargarManifiesto(sb, rutaId);
  const { data } = await sb.from("configuracion").select("nombre_fantasia").eq("id", 1).maybeSingle();
  const pdf = await generarPdfManifiesto(m, (data?.nombre_fantasia as string) ?? "Ríos de Manantiales", new Date());
  return new Response(Buffer.from(pdf.bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${descargar ? "attachment" : "inline"}; filename="manifiesto-${m.ruta.numero}.pdf"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
