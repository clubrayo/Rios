import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { traducirError, ErrorDatos } from "../portal/repo";
import type { ProductoAdmin } from "./esquema";

/** Lecturas del catálogo para el propietario (RLS: prod_prop y cpp_prop). Las escrituras van por funciones de la base. */
const COLUMNAS = "id, sku, nombre, descripcion, presentacion, categoria, activo, venta_empresas, venta_domicilio, precio_neto, es_precio_demo, precio_domicilio, retornable, precio_envase_neto, precio_envase_domicilio, unidades_carga, controla_stock, stock_disponible, orden, actualizado_en";

interface Fila {
  id: string; sku: string; nombre: string; descripcion: string | null; presentacion: string | null; categoria: string;
  activo: boolean; venta_empresas: boolean; venta_domicilio: boolean; precio_neto: number | null; es_precio_demo: boolean;
  precio_domicilio: number | null; retornable: boolean; precio_envase_neto: number | null; precio_envase_domicilio: number | null;
  unidades_carga: number | string; controla_stock: boolean; stock_disponible: number; orden: number; actualizado_en: string;
}

const n = (v: number | string | null) => (v === null ? null : Number(v));

export function aProductoAdmin(f: Fila): ProductoAdmin {
  return {
    id: f.id, sku: f.sku, nombre: f.nombre, descripcion: f.descripcion, presentacion: f.presentacion, categoria: f.categoria,
    activo: f.activo, ventaEmpresas: f.venta_empresas, ventaDomicilio: f.venta_domicilio,
    precioNeto: n(f.precio_neto), esPrecioDemo: f.es_precio_demo, precioDomicilio: n(f.precio_domicilio),
    retornable: f.retornable, precioEnvaseNeto: n(f.precio_envase_neto), precioEnvaseDomicilio: n(f.precio_envase_domicilio),
    unidadesCarga: Number(f.unidades_carga), controlaStock: f.controla_stock, stockDisponible: f.stock_disponible,
    orden: f.orden, actualizadoEn: f.actualizado_en,
  };
}

function revisar<T>(r: { data: T | null; error: Parameters<typeof traducirError>[0] }): T {
  const e = traducirError(r.error);
  if (e) throw e;
  if (r.data === null) throw new ErrorDatos(404, "No encontrado.");
  return r.data;
}

export async function listarProductosAdmin(sb: SupabaseClient): Promise<ProductoAdmin[]> {
  return revisar(await sb.from("productos").select(COLUMNAS).order("orden").order("nombre").returns<Fila[]>()).map(aProductoAdmin);
}

export async function obtenerProductoAdmin(sb: SupabaseClient, id: string): Promise<ProductoAdmin | null> {
  const r = await sb.from("productos").select(COLUMNAS).eq("id", id).maybeSingle<Fila>();
  const e = traducirError(r.error);
  if (e) throw e;
  return r.data ? aProductoAdmin(r.data) : null;
}

export interface Categoria { codigo: string; nombre: string; cuentaMinimo: boolean; activa: boolean; orden: number }

export async function listarCategorias(sb: SupabaseClient): Promise<Categoria[]> {
  const filas = revisar(await sb.from("categorias_producto").select("codigo, nombre, cuenta_minimo_bidones, activa, orden").order("orden").order("nombre")
    .returns<{ codigo: string; nombre: string; cuenta_minimo_bidones: boolean; activa: boolean; orden: number }[]>());
  return filas.map((c) => ({ codigo: c.codigo, nombre: c.nombre, cuentaMinimo: c.cuenta_minimo_bidones, activa: c.activa, orden: c.orden }));
}

export interface CambioPrecio { id: number; campo: string; valorAnterior: number | null; valorNuevo: number | null; cambiadoEn: string; cambiadoPor: string | null }

export async function historialPrecios(sb: SupabaseClient, productoId: string): Promise<CambioPrecio[]> {
  const filas = revisar(await sb.from("cambios_precio_producto").select("id, campo, valor_anterior, valor_nuevo, cambiado_en, cambiado_por")
    .eq("producto_id", productoId).order("cambiado_en", { ascending: false }).order("id", { ascending: false }).limit(200)
    .returns<{ id: number; campo: string; valor_anterior: number | null; valor_nuevo: number | null; cambiado_en: string; cambiado_por: string | null }[]>());
  return filas.map((f) => ({ id: f.id, campo: f.campo, valorAnterior: n(f.valor_anterior), valorNuevo: n(f.valor_nuevo), cambiadoEn: f.cambiado_en, cambiadoPor: f.cambiado_por }));
}

/** Nombre de quien hizo un cambio: hoy solo el propietario puede cambiar precios. */
export async function nombresPropietarios(sb: SupabaseClient): Promise<Map<string, string>> {
  const r = await sb.from("propietarios").select("user_id, nombre").returns<{ user_id: string; nombre: string }[]>();
  return new Map((r.data ?? []).map((p) => [p.user_id, p.nombre]));
}
