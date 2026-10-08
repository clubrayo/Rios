import type { CategoriaProducto } from "@/lib/pricing/types";

/** Datos mínimos y públicos que recibe el navegador. Los precios son informativos: el total lo calcula el servidor. */
export interface ProductoPublico {
  id: string;
  nombre: string;
  categoria: CategoriaProducto;
  precioNeto: number | null;
  esPrecioDemo: boolean;
  usoSugerido: string;
}
