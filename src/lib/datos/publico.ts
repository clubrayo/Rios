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

const PLURAL: Record<ProductoPublico["categoria"], string> = {
  bidon: "los bidones",
  dispensador: "los dispensadores",
  accesorio: "los accesorios",
};

/** "los dispensadores" si solo ellos tienen precio de demostración; null si ningún precio es demo. */
export function categoriasConPrecioDemo(productos: Pick<ProductoPublico, "categoria" | "esPrecioDemo">[]): string | null {
  const cats = [...new Set(productos.filter((p) => p.esPrecioDemo).map((p) => p.categoria))];
  if (cats.length === 0) return null;
  const nombres = cats.map((c) => PLURAL[c]);
  return nombres.length === 1 ? nombres[0]! : `${nombres.slice(0, -1).join(", ")} y ${nombres.at(-1)}`;
}
