import type { ProductoPublico } from "@/components/cotizador/tipos";
import type { FuenteDatos, ProductoCatalogo } from "./tipos";
import { disponibleEmpresas } from "../pricing/types";

/** Solo los campos que el navegador necesita. Stock y SKU interno no salen del servidor. */
export function aPublico(p: ProductoCatalogo): ProductoPublico {
  return {
    id: p.id,
    nombre: p.nombre,
    categoria: p.categoria,
    categoriaNombre: p.categoriaNombre,
    precioNeto: p.precioNeto,
    esPrecioDemo: p.esPrecioDemo,
    usoSugerido: p.usoSugerido,
  };
}

export async function catalogoPublico(fuente: FuenteDatos) {
  const [productos, coberturas] = await Promise.all([fuente.productos(), fuente.coberturas()]);
  return {
    productos: productos.filter(disponibleEmpresas).map(aPublico),
    comunas: coberturas.filter((c) => c.activa).map((c) => c.comuna).sort((a, b) => a.localeCompare(b, "es")),
  };
}

const PLURAL: Record<string, string> = {
  bidon: "los bidones",
  dispensador: "los dispensadores",
  accesorio: "los accesorios",
};

/**
 * Agrupa productos por categoría para mostrarlos: bidones primero y luego las demás en orden de
 * aparición (el catálogo ya viene ordenado), con el nombre de la categoría como título.
 */
export function agruparPorCategoria<T extends { categoria: string; categoriaNombre?: string }>(productos: T[]): { titulo: string; categoria: string; lista: T[] }[] {
  const grupos = new Map<string, { titulo: string; categoria: string; lista: T[] }>();
  for (const p of [...productos.filter((x) => x.categoria === "bidon"), ...productos.filter((x) => x.categoria !== "bidon")]) {
    const g = grupos.get(p.categoria) ?? { titulo: p.categoriaNombre ?? (p.categoria === "bidon" ? "Bidones" : p.categoria === "dispensador" ? "Dispensadores" : p.categoria), categoria: p.categoria, lista: [] };
    g.lista.push(p);
    grupos.set(p.categoria, g);
  }
  return [...grupos.values()];
}

/** "los dispensadores" si solo ellos tienen precio de demostración; null si ningún precio es demo. */
export function categoriasConPrecioDemo(productos: Pick<ProductoPublico, "categoria" | "esPrecioDemo">[]): string | null {
  const cats = [...new Set(productos.filter((p) => p.esPrecioDemo).map((p) => p.categoria))];
  if (cats.length === 0) return null;
  const nombres = cats.map((c) => PLURAL[c] ?? `los productos de la categoría ${c}`);
  return nombres.length === 1 ? nombres[0]! : `${nombres.slice(0, -1).join(", ")} y ${nombres.at(-1)}`;
}
