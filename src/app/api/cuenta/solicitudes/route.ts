import { z } from "zod";
import { apiUsuario, esRespuesta } from "@/lib/auth/servidor";
import { esquemaSolicitudPublica } from "@/lib/cotizador/servicio";
import { crearLimitador } from "@/lib/limite";
import { fallo, leerJson, manejarError, ok } from "@/lib/portal/api";
import { traducirError } from "@/lib/portal/repo";

const permitir = crearLimitador(5, 10 * 60_000);
const esquema = z.object({ solicitud: esquemaSolicitudPublica, comentario: z.string().trim().max(1000).nullish() }).strict();

/** Un cliente enrolado pide una cotización formal. Mauricio la revisa y la emite desde el portal. */
export async function POST(req: Request) {
  const acceso = await apiUsuario();
  if (esRespuesta(acceso)) return acceso;
  try {
    if (!permitir(acceso.usuario.id)) return fallo(429, "Ya enviaste varias solicitudes. Espera unos minutos.");
    const d = esquema.safeParse(await leerJson(req, 10_000));
    if (!d.success) return fallo(400, "La solicitud no es válida.");
    const { data: miembro } = await acceso.supabase.from("miembros_empresa").select("empresa_id").eq("user_id", acceso.usuario.id).limit(1).maybeSingle<{ empresa_id: string }>();
    if (!miembro) return fallo(409, "Completa los datos de tu empresa antes de solicitar una cotización formal.", { destino: "/cuenta" });
    const r = await acceso.supabase
      .from("solicitudes_cotizacion")
      .insert({ empresa_id: miembro.empresa_id, user_id: acceso.usuario.id, datos: d.data.solicitud, comentario: d.data.comentario ?? null })
      .select("id")
      .single<{ id: string }>();
    const err = traducirError(r.error);
    if (err) throw err;
    return ok({ id: r.data!.id }, 201);
  } catch (e) {
    return manejarError(e);
  }
}
