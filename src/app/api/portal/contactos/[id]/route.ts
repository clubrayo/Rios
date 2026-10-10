import { conPropietario } from "@/lib/portal/guardia";
import { exigirUuid, fallo, leerJson, ok } from "@/lib/portal/api";
import { actualizarDestinatario, buscarPorRut } from "@/lib/portal/repo";
import { esquemaContactoEdicion } from "@/lib/portal/contactos";

export const PATCH = conPropietario<{ id: string }>(async ({ sb, req, params }) => {
  exigirUuid(params.id);
  const d = esquemaContactoEdicion.safeParse(await leerJson(req, 8000));
  if (!d.success) return fallo(400, d.error.issues[0]?.message ?? "Datos no válidos.");
  if (d.data.rut) {
    const otros = (await buscarPorRut(sb, d.data.rut)).filter((x) => x.id !== params.id);
    if (otros.length) return fallo(409, "Ya existe otro cliente con ese RUT.", { existente: otros[0] });
  }
  await actualizarDestinatario(sb, params.id, d.data);
  return ok({ id: params.id });
});
