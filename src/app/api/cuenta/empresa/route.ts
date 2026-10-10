import { z } from "zod";
import { apiUsuario, esRespuesta } from "@/lib/auth/servidor";
import { normalizarRut, validarRut } from "@/lib/chile/rut";
import { fallo, leerJson, manejarError, ok } from "@/lib/portal/api";
import { traducirError } from "@/lib/portal/repo";

const t = (max: number) => z.string().trim().max(max).nullish().transform((v) => (v ? v : null));
const esquema = z
  .object({
    tipo: z.enum(["empresa", "persona"]),
    rut: z.string().trim().refine(validarRut, "El RUT no es válido."),
    razon_social: t(160),
    nombre_contacto: t(120),
    giro: t(160),
    correo: t(254).refine((v) => v === null || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v), "Correo no válido."),
    telefono: t(30),
    direccion: t(200),
    comuna: t(60),
  })
  .strict()
  .refine((d) => d.razon_social || d.nombre_contacto, { message: "Indica la razón social o tu nombre." });

/** Un cliente con sesión completa los datos de su empresa (no da acceso al portal). */
export async function POST(req: Request) {
  const acceso = await apiUsuario();
  if (esRespuesta(acceso)) return acceso;
  try {
    const d = esquema.safeParse(await leerJson(req, 4000));
    if (!d.success) return fallo(400, d.error.issues[0]?.message ?? "Datos no válidos.");
    const { data, error } = await acceso.supabase.rpc("registrar_cliente_web", { p: { ...d.data, rut: normalizarRut(d.data.rut) } });
    const err = traducirError(error);
    if (err) return fallo(err.estado === 409 ? 409 : 400, error?.message ?? err.message);
    return ok({ estado: data });
  } catch (e) {
    return manejarError(e);
  }
}
