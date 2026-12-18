import { conPropietario } from "@/lib/portal/guardia";
import { fallo, leerJson, ok } from "@/lib/portal/api";
import { rpc } from "@/lib/portal/repo";
import { esquemaCrearProducto } from "@/lib/productos/esquema";

/** Crear un producto. `clave` hace idempotente el reintento; la base valida todo de nuevo y exige propietario. */
export const POST = conPropietario(async ({ sb, req }) => {
  const v = esquemaCrearProducto.safeParse(await leerJson(req, 5_000));
  if (!v.success) return fallo(400, v.error.issues[0]?.message ?? "Datos no válidos.");
  const r = await rpc<{ repetido: boolean; producto: { id: string; sku: string } }>(sb, "crear_producto", { p: v.data.producto, p_clave: v.data.clave });
  return ok({ id: r.producto.id, sku: r.producto.sku, repetido: r.repetido });
});
