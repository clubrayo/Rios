/**
 * Catálogo de productos (Portal › Productos): validación del formulario, conversión neto ↔ IVA y filtros.
 * Lo mismo se valida otra vez en la base (crear_producto / actualizar_producto): el navegador no decide nada.
 *
 * Reglas de precio por canal (las del sistema desde el 26-10-2026):
 * - Empresas: precio NETO; el IVA se agrega al cotizar.
 * - Domicilio: precio FINAL, con IVA incluido.
 */
import { z } from "zod";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_PRECIO = 10_000_000;

const precio = z
  .number({ error: "Precio no válido" })
  .int("Los precios son montos enteros en pesos")
  .min(0, "El precio no puede ser negativo")
  .max(MAX_PRECIO, "El precio máximo es $10.000.000")
  .nullable();

export const esquemaProducto = z
  .object({
    sku: z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9-]{1,29}$/, "El código debe tener de 2 a 30 caracteres: letras, números y guiones"),
    nombre: z.string().trim().min(2, "Indica el nombre").max(120, "Máximo 120 caracteres"),
    descripcion: z.string().trim().max(500, "Máximo 500 caracteres").nullable(),
    presentacion: z.string().trim().max(60, "Máximo 60 caracteres").nullable(),
    categoria: z.string().regex(/^[a-z0-9_]{2,30}$/, "Elige una categoría"),
    ventaEmpresas: z.boolean(),
    ventaDomicilio: z.boolean(),
    precioNeto: precio,
    esPrecioDemo: z.boolean(),
    precioDomicilio: precio,
    retornable: z.boolean(),
    precioEnvaseNeto: precio,
    precioEnvaseDomicilio: precio,
    unidadesCarga: z.number().gt(0, "Debe ser mayor que 0").max(100, "Máximo 100").refine((v) => Math.round(v * 100) === v * 100, "Hasta dos decimales"),
    controlaStock: z.boolean(),
    stockDisponible: z.number().int("El stock es un número entero").min(0, "No puede ser negativo").max(1_000_000),
    orden: z.number().int().min(0).max(10_000).optional(),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (!v.retornable && (v.precioEnvaseNeto !== null || v.precioEnvaseDomicilio !== null)) {
      ctx.addIssue({ code: "custom", path: ["precioEnvaseNeto"], message: "Solo los productos retornables tienen precio de envase" });
    }
    if (v.ventaEmpresas && v.precioNeto === null) {
      ctx.addIssue({ code: "custom", path: ["precioNeto"], message: "Para ofrecerlo a empresas indica el precio neto" });
    }
  });
export type ProductoEntrada = z.infer<typeof esquemaProducto>;

export const esquemaCrearProducto = z.object({ producto: esquemaProducto, clave: z.string().regex(UUID, "Clave no válida") }).strict();
export const esquemaActualizarProducto = z.object({ producto: esquemaProducto, version: z.string().min(10).max(40) }).strict();
export const esquemaEstadoProducto = z.object({ activo: z.boolean() }).strict();
export const esquemaCategoria = z
  .object({
    codigo: z.string().trim().toLowerCase().regex(/^[a-z0-9_]{2,30}$/, "Código: de 2 a 30 letras minúsculas, números o _"),
    nombre: z.string().trim().min(2, "Indica el nombre").max(60),
    cuentaMinimo: z.boolean(),
    activa: z.boolean(),
    orden: z.number().int().min(0).max(10_000),
  })
  .strict();

/** Neto equivalente a un precio final con IVA incluido (redondeado al peso, igual que la base). */
export const netoDesdeFinal = (final: number, tasaIva: number) => Math.round(final / (1 + tasaIva));
/** Precio con IVA de un neto (como en las cotizaciones de empresas). */
export const finalDesdeNeto = (neto: number, tasaIva: number) => neto + Math.round(neto * tasaIva);

// ---------------------------------------------------------------------
// Listado y filtros
// ---------------------------------------------------------------------
export interface ProductoAdmin {
  id: string;
  sku: string;
  nombre: string;
  descripcion: string | null;
  presentacion: string | null;
  categoria: string;
  activo: boolean;
  ventaEmpresas: boolean;
  ventaDomicilio: boolean;
  precioNeto: number | null;
  esPrecioDemo: boolean;
  precioDomicilio: number | null;
  retornable: boolean;
  precioEnvaseNeto: number | null;
  precioEnvaseDomicilio: number | null;
  unidadesCarga: number;
  controlaStock: boolean;
  stockDisponible: number;
  orden: number;
  actualizadoEn: string;
}

export interface FiltrosProductos {
  q: string;
  categoria: string | null;
  estado: "todos" | "habilitados" | "deshabilitados";
  canal: "todos" | "empresas" | "domicilio" | "sin_canal";
}

const una = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export function leerFiltrosProductos(sp: Record<string, string | string[] | undefined>): FiltrosProductos {
  const estado = una(sp.estado);
  const canal = una(sp.canal);
  const categoria = una(sp.categoria);
  return {
    q: una(sp.q).trim().slice(0, 80),
    categoria: /^[a-z0-9_]{2,30}$/.test(categoria) ? categoria : null,
    estado: estado === "habilitados" || estado === "deshabilitados" ? estado : "todos",
    canal: canal === "empresas" || canal === "domicilio" || canal === "sin_canal" ? canal : "todos",
  };
}

/** Sin tildes ni mayúsculas, para buscar "bidon" y encontrar "Bidón". */
const normal = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

export function filtrarProductos<T extends Pick<ProductoAdmin, "sku" | "nombre" | "categoria" | "activo" | "ventaEmpresas" | "ventaDomicilio"> & { presentacion?: string | null }>(lista: T[], f: FiltrosProductos): T[] {
  const q = normal(f.q);
  return lista.filter((p) =>
    (!q || normal(`${p.nombre} ${p.sku} ${p.presentacion ?? ""}`).includes(q))
    && (!f.categoria || p.categoria === f.categoria)
    && (f.estado === "todos" || (f.estado === "habilitados") === p.activo)
    && (f.canal === "todos"
      || (f.canal === "empresas" && p.ventaEmpresas)
      || (f.canal === "domicilio" && p.ventaDomicilio)
      || (f.canal === "sin_canal" && !p.ventaEmpresas && !p.ventaDomicilio)));
}

/** Dónde se puede vender hoy. "Deshabilitado" manda sobre los canales. */
export function textoDisponibilidad(p: Pick<ProductoAdmin, "activo" | "ventaEmpresas" | "ventaDomicilio">): string {
  if (!p.activo) return "Deshabilitado: no se ofrece en ningún canal";
  if (p.ventaEmpresas && p.ventaDomicilio) return "Empresas y domicilio";
  if (p.ventaEmpresas) return "Solo empresas";
  if (p.ventaDomicilio) return "Solo domicilio";
  return "Habilitado, sin canal: no se ofrece todavía";
}

export const ETIQUETA_CAMPO_PRECIO: Record<string, string> = {
  precio_neto: "Empresas: precio neto",
  precio_domicilio: "Domicilio: precio final (IVA incl.)",
  precio_envase_neto: "Empresas: envase nuevo neto",
  precio_envase_domicilio: "Domicilio: envase nuevo final",
  es_precio_demo: "Precio de demostración (empresas)",
};
