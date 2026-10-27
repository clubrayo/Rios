import { conPropietario } from "@/lib/portal/guardia";
import { exigirUuid, fallo, leerJson, ok } from "@/lib/portal/api";
import { vincularRepartidor } from "@/lib/portal/esquemas-operacion";
import { rpc } from "@/lib/reparto/repo";

/**
 * Da acceso al portal del repartidor a una cuenta existente (el repartidor se registra con
 * su correo y Mauricio la vincula). Nadie obtiene el rol registrándose por su cuenta.
 */
export const POST = conPropietario<{ id: string }>(async ({ sb, req, params }) => {
  exigirUuid(params.id);
  const v = vincularRepartidor.safeParse(await leerJson(req, 1_000));
  if (!v.success) return fallo(400, "Correo no válido.");
  await rpc(sb, "vincular_repartidor", { p_repartidor: params.id, p_correo: v.data.correo });
  return ok();
});
