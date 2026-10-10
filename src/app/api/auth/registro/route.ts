import { z } from "zod";
import { clienteSesion } from "@/lib/supabase/servidor";
import { crearLimitador } from "@/lib/limite";
import { fallo, leerJson, manejarError, ok } from "@/lib/portal/api";

const permitir = crearLimitador(5, 10 * 60_000);
const esquema = z
  .object({
    nombre: z.string().trim().min(2, "Indica tu nombre.").max(120),
    correo: z.string().trim().email("Correo no válido.").max(254),
    clave: z.string().min(8, "La contraseña debe tener al menos 8 caracteres.").max(200),
  })
  .strict();

/**
 * Registro de clientes. Crea solo la cuenta de acceso: no otorga ningún rol.
 * El nombre se guarda como dato informativo y nunca se usa para dar permisos.
 */
export async function POST(req: Request) {
  try {
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
    if (!permitir(ip)) return fallo(429, "Demasiados registros desde esta conexión. Inténtalo más tarde.");
    const sb = await clienteSesion();
    if (!sb) return fallo(503, "El registro aún no está habilitado: falta conectar la base de datos.");
    const d = esquema.safeParse(await leerJson(req, 4000));
    if (!d.success) return fallo(400, d.error.issues[0]?.message ?? "Datos no válidos.");
    const origen = new URL(req.url).origin;
    const { data, error } = await sb.auth.signUp({
      email: d.data.correo.toLowerCase(),
      password: d.data.clave,
      options: { data: { nombre: d.data.nombre }, emailRedirectTo: `${origen}/auth/confirmar?siguiente=/cuenta` },
    });
    if (error) return fallo(400, error.code === "weak_password" ? "La contraseña es muy débil." : "No pudimos crear la cuenta. Revisa los datos o ingresa si ya tienes una.");
    return ok({ confirmarCorreo: !data.session, destino: "/cuenta" });
  } catch (e) {
    return manejarError(e);
  }
}
