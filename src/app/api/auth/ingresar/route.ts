import { z } from "zod";
import { clienteSesion } from "@/lib/supabase/servidor";
import { destinoPorRol } from "@/lib/auth/acceso";
import { crearLimitador } from "@/lib/limite";
import { fallo, leerJson, manejarError, ok } from "@/lib/portal/api";

const permitir = crearLimitador(10, 60_000);
const esquema = z.object({ correo: z.string().trim().email().max(254), clave: z.string().min(1).max(200), siguiente: z.string().max(300).nullish() }).strict();

export async function POST(req: Request) {
  try {
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
    if (!permitir(ip)) return fallo(429, "Demasiados intentos. Espera un minuto.");
    const sb = await clienteSesion();
    if (!sb) return fallo(503, "El ingreso aún no está habilitado: falta conectar la base de datos.");
    const d = esquema.safeParse(await leerJson(req, 4000));
    if (!d.success) return fallo(400, "Ingresa un correo y una contraseña válidos.");
    const { error } = await sb.auth.signInWithPassword({ email: d.data.correo.toLowerCase(), password: d.data.clave });
    if (error) return fallo(401, error.code === "email_not_confirmed" ? "Confirma tu correo antes de ingresar." : "Correo o contraseña incorrectos.");
    // El destino depende del rol guardado en la base, no de lo que diga el usuario.
    const [prop, rep, ven] = await Promise.all([sb.rpc("es_propietario"), sb.rpc("es_repartidor"), sb.rpc("es_vendedor")]);
    const destino = destinoPorRol({ esPropietario: prop.data === true, esRepartidor: rep.data === true, esVendedor: ven.data === true }, d.data.siguiente ?? null);
    return ok({ destino });
  } catch (e) {
    return manejarError(e);
  }
}
