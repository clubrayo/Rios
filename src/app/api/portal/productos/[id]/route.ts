import { conPropietario } from "@/lib/portal/guardia";
import { exigirUuid, fallo, leerJson, ok } from "@/lib/portal/api";
import { rpc } from "@/lib/portal/repo";
import { esquemaActualizarProducto } from "@/lib/productos/esquema";

/**
 * Modificar un producto. `version` es el actualizado_en que vio el formulario: si otro cambio llegó
 * antes, la base responde 409 y se pide recargar. El código (SKU) no cambia.
 */
export const PUT = conPropietario<{ id: string }>(async ({ sb, req, params }) => {
  exigirUuid(params.id);
  const v = esquemaActualizarProducto.safeParse(await leerJson(req, 5_000));
  if (!v.success) return fallo(400, v.error.issues[0]?.message ?? "Datos no válidos.");
  const r = await rpc<{ sinCambios: boolean; producto: { actualizado_en: string } }>(sb, "actualizar_producto", {
    p_id: params.id, p: v.data.producto, p_version: v.data.version,
  });
  return ok({ sinCambios: r.sinCambios, version: r.producto.actualizado_en });
});
