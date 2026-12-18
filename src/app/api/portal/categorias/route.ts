import { conPropietario } from "@/lib/portal/guardia";
import { fallo, leerJson, ok } from "@/lib/portal/api";
import { rpc } from "@/lib/portal/repo";
import { esquemaCategoria } from "@/lib/productos/esquema";

/** Crear o modificar una categoría (el código no cambia; las categorías no se borran, se desactivan). */
export const POST = conPropietario(async ({ sb, req }) => {
  const v = esquemaCategoria.safeParse(await leerJson(req, 1_000));
  if (!v.success) return fallo(400, v.error.issues[0]?.message ?? "Datos no válidos.");
  const c = v.data;
  await rpc(sb, "guardar_categoria", { p_codigo: c.codigo, p_nombre: c.nombre, p_cuenta_minimo: c.cuentaMinimo, p_activa: c.activa, p_orden: c.orden });
  return ok();
});
