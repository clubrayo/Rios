import { conPropietario } from "@/lib/portal/guardia";
import { fallo, leerJson, ok } from "@/lib/portal/api";
import { productoOperacion } from "@/lib/portal/esquemas-operacion";
import { traducirError } from "@/lib/portal/repo";

/** Precios de empresas (neto) y de domicilio (final), envases, disponibilidad y espacio de carga. */
export const PUT = conPropietario<{ sku: string }>(async ({ sb, req, params }) => {
  if (!/^[A-Z0-9-]{2,30}$/i.test(params.sku)) return fallo(404, "No encontrado.");
  const v = productoOperacion.safeParse(await leerJson(req, 2_000));
  if (!v.success) return fallo(400, v.error.issues[0]?.message ?? "Datos no válidos.");
  const p = v.data;
  const r = await sb.from("productos").update({
    precio_neto: p.precioNeto,
    es_precio_demo: p.esPrecioDemo,
    activo: p.activo,
    venta_domicilio: p.ventaDomicilio,
    retornable: p.retornable,
    precio_envase_neto: p.retornable ? p.precioEnvaseNeto : null,
    precio_domicilio: p.precioDomicilio,
    precio_envase_domicilio: p.retornable ? p.precioEnvaseDomicilio : null,
    unidades_carga: p.unidadesCarga,
  }).eq("sku", params.sku.toUpperCase()).select("sku");
  const e = traducirError(r.error);
  if (e) throw e;
  if (!r.data?.length) return fallo(404, "Producto no encontrado.");
  return ok();
});
