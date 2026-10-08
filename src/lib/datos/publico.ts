import type { ProductoPublico } from "@/components/cotizador/tipos";
import type { FuenteDatos, ProductoCatalogo } from "./tipos";

/** Solo los campos que el navegador necesita. Stock y SKU interno no salen del servidor. */
export function aPublico(p: ProductoCatalogo): ProductoPublico {
  return {
    id: p.id,
    nombre: p.nombre,
    categoria: p.categoria,
    precioNeto: p.precioNeto,
    esPrecioDemo: p.esPrecioDemo,
    usoSugerido: p.usoSugerido,
  };
}

export async function catalogoPublico(fuente: FuenteDatos) {
  const [productos, coberturas] = await Promise.all([fuente.productos(), fuente.coberturas()]);
  return {
    productos: productos.filter((p) => p.activo).map(aPublico),
    comunas: coberturas.filter((c) => c.activa).map((c) => c.comuna).sort((a, b) => a.localeCompare(b, "es")),
  };
}
