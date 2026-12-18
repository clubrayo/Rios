import { conPropietario } from "@/lib/portal/guardia";
import { exigirUuid, fallo, leerJson, ok } from "@/lib/portal/api";
import { rpc } from "@/lib/portal/repo";
import { esquemaEstadoProducto } from "@/lib/productos/esquema";

/** Habilitar o deshabilitar. Deshabilitado: deja de ofrecerse, pero sigue en pedidos y cotizaciones anteriores. */
export const POST = conPropietario<{ id: string }>(async ({ sb, req, params }) => {
  exigirUuid(params.id);
  const v = esquemaEstadoProducto.safeParse(await leerJson(req, 200));
  if (!v.success) return fallo(400, "Indica si se habilita o deshabilita.");
  const r = await rpc<{ sinCambios: boolean }>(sb, "cambiar_estado_producto", { p_id: params.id, p_activo: v.data.activo });
  return ok({ sinCambios: r.sinCambios });
});
