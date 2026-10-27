import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ErrorDatos, traducirError } from "../portal/repo";
import { armarManifiesto, type FilaIntento, type FilaLinea, type FilaParada, type FilaPedido, type FilaRuta, type Manifiesto } from "./manifiesto";

/** Llama una función de la base y traduce sus errores a respuestas HTTP. */
export async function rpc<T = unknown>(sb: SupabaseClient, fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const r = await sb.rpc(fn, args);
  const e = traducirError(r.error);
  if (e) throw e;
  return r.data as T;
}

function datos<T>(r: { data: T | null; error: Parameters<typeof traducirError>[0] }): T {
  const e = traducirError(r.error);
  if (e) throw e;
  if (r.data === null) throw new ErrorDatos(404, "No encontrado.");
  return r.data;
}

export const COLUMNAS_RUTA = "id, numero, fecha, estado, orden_fuente, orden_detalle, distancia_m, duracion_s, iniciada_en, cerrada_en, vehiculo_id, repartidor_id";
const COLUMNAS_PEDIDO_MANIFIESTO =
  "id, numero, solicitante_nombre, solicitante_telefono, mismo_receptor, destinatario_nombre, destinatario_telefono, direccion, comuna, referencias, instrucciones, observaciones, notas_internas, lat, lng, geo_estado, estado, confirmacion, medio_pago, pago_estado, total, monto_pagado";

/**
 * Manifiesto de una ruta. Sirve tanto al propietario como al repartidor: RLS decide
 * qué filas ve cada uno (un repartidor que pida una ruta ajena recibe 404).
 */
export async function cargarManifiesto(sb: SupabaseClient, rutaId: string): Promise<Manifiesto> {
  const ruta = datos(await sb.from("rutas").select(COLUMNAS_RUTA).eq("id", rutaId).maybeSingle()) as FilaRuta;
  const [veh, rep, par] = await Promise.all([
    sb.from("vehiculos").select("id, nombre, patente, capacidad_unidades").eq("id", ruta.vehiculo_id).maybeSingle(),
    ruta.repartidor_id ? sb.from("repartidores").select("id, nombre, telefono").eq("id", ruta.repartidor_id).maybeSingle() : Promise.resolve({ data: null, error: null }),
    sb.from("paradas").select("id, ruta_id, pedido_id, orden, estado, carga, cerrada_en").eq("ruta_id", rutaId).order("orden"),
  ]);
  for (const r of [veh, rep, par]) {
    const e = traducirError(r.error);
    if (e) throw e;
  }
  const paradas = (par.data ?? []) as FilaParada[];
  const ids = [...new Set(paradas.map((p) => p.pedido_id))];
  const pids = paradas.map((p) => p.id);
  const [ped, lin, int] = ids.length
    ? await Promise.all([
        sb.from("pedidos_domicilio").select(COLUMNAS_PEDIDO_MANIFIESTO).in("id", ids),
        sb.from("lineas_pedido_domicilio").select("pedido_id, sku, nombre, cantidad, retornable, envases_entregados, envases_comprados").in("pedido_id", ids).order("sku"),
        sb.from("intentos_entrega").select("id, parada_id, resultado, receptor, motivo, observaciones, nueva_fecha, registrado_en, pago_declarado").in("parada_id", pids).is("revertido_en", null),
      ])
    : [{ data: [], error: null }, { data: [], error: null }, { data: [], error: null }];
  for (const r of [ped, lin, int]) {
    const e = traducirError(r.error);
    if (e) throw e;
  }
  return armarManifiesto({
    ruta,
    vehiculo: veh.data as { id: string; nombre: string; patente: string | null; capacidad_unidades: number } | null,
    repartidor: rep.data as { id: string; nombre: string; telefono: string | null } | null,
    paradas,
    pedidos: (ped.data ?? []) as FilaPedido[],
    lineas: (lin.data ?? []) as FilaLinea[],
    intentos: (int.data ?? []) as FilaIntento[],
  });
}

export interface ResumenRuta extends FilaRuta {
  vehiculo: string;
  repartidor: string | null;
  paradas: number;
  pendientes: number;
  carga: number;
  capacidad: number;
}

/** Rutas visibles para el usuario (RLS) en un rango de fechas, con totales. */
export async function listarRutas(sb: SupabaseClient, desde: string, hasta: string): Promise<ResumenRuta[]> {
  const rutas = datos(await sb.from("rutas").select(COLUMNAS_RUTA).gte("fecha", desde).lte("fecha", hasta).neq("estado", "anulada").order("fecha").order("numero")) as FilaRuta[];
  if (!rutas.length) return [];
  const [veh, rep, par] = await Promise.all([
    sb.from("vehiculos").select("id, nombre, capacidad_unidades").in("id", [...new Set(rutas.map((r) => r.vehiculo_id))]),
    sb.from("repartidores").select("id, nombre").in("id", [...new Set(rutas.map((r) => r.repartidor_id).filter((x): x is string => !!x))]),
    sb.from("paradas").select("ruta_id, estado, carga").in("ruta_id", rutas.map((r) => r.id)).neq("estado", "retirada"),
  ]);
  for (const r of [veh, rep, par]) {
    const e = traducirError(r.error);
    if (e) throw e;
  }
  const vs = new Map((veh.data ?? []).map((v: { id: string; nombre: string; capacidad_unidades: number }) => [v.id, v]));
  const rs = new Map((rep.data ?? []).map((v: { id: string; nombre: string }) => [v.id, v.nombre]));
  const ps = (par.data ?? []) as { ruta_id: string; estado: string; carga: number }[];
  return rutas.map((r) => {
    const mias = ps.filter((p) => p.ruta_id === r.id);
    return {
      ...r,
      vehiculo: vs.get(r.vehiculo_id)?.nombre ?? "—",
      capacidad: Number(vs.get(r.vehiculo_id)?.capacidad_unidades ?? 0),
      repartidor: r.repartidor_id ? rs.get(r.repartidor_id) ?? null : null,
      paradas: mias.length,
      pendientes: mias.filter((p) => p.estado === "pendiente").length,
      carga: mias.reduce((a, p) => a + Number(p.carga), 0),
    };
  });
}
