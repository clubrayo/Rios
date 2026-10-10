import { conPropietario } from "@/lib/portal/guardia";
import { fallo, leerJson, ok } from "@/lib/portal/api";
import { buscarPorRut, crearDestinatario } from "@/lib/portal/repo";
import { esquemaContacto } from "@/lib/portal/contactos";

/** Crea un cliente o contacto no enrolado. No crea cuentas de acceso. */
export const POST = conPropietario(async ({ sb, req }) => {
  const d = esquemaContacto.safeParse(await leerJson(req, 8000));
  if (!d.success) return fallo(400, d.error.issues[0]?.message ?? "Datos no válidos.", { errores: d.error.issues.map((i) => ({ campo: i.path.join("."), mensaje: i.message })) });
  if (d.data.rut) {
    const existentes = await buscarPorRut(sb, d.data.rut);
    if (existentes.length) return fallo(409, "Ya existe un cliente con ese RUT.", { existente: existentes[0] });
  }
  const { id } = await crearDestinatario(sb, d.data);
  return ok({ id }, 201);
});
