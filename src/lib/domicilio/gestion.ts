import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ErrorDatos, traducirError } from "../portal/repo";
import type { Confirmacion, EstadoPedido, GeoEstado, MedioPago, MetodoConfirmacion, PagoEstado } from "./tipos";

export interface FiltrosPedidos {
  desde?: string;
  hasta?: string;
  estado?: EstadoPedido;
  confirmacion?: Confirmacion;
  pago?: PagoEstado;
  geo?: GeoEstado;
  q?: string;
}

export interface FilaPedidoLista {
  id: string;
  numero: string;
  creado_en: string;
  fecha_solicitada: string;
  fecha_programada: string;
  solicitante_nombre: string;
  solicitante_telefono: string;
  destinatario_nombre: string;
  comuna: string;
  total: number;
  estado: EstadoPedido;
  confirmacion: Confirmacion;
  metodo_confirmacion: MetodoConfirmacion | null;
  pago_estado: PagoEstado;
  medio_pago: MedioPago;
  geo_estado: GeoEstado;
  /** web | vendedor | propietario | empresa */
  origen: string;
  /** Ruta pendiente en la que está (si está asignado). */
  ruta: { id: string; numero: string } | null;
}

const COLUMNAS_LISTA = "id, numero, creado_en, fecha_solicitada, fecha_programada, solicitante_nombre, solicitante_telefono, destinatario_nombre, comuna, total, estado, confirmacion, metodo_confirmacion, pago_estado, medio_pago, geo_estado, origen";

export async function listarPedidos(sb: SupabaseClient, f: FiltrosPedidos, limite = 300): Promise<FilaPedidoLista[]> {
  let q = sb.from("pedidos_domicilio").select(COLUMNAS_LISTA).order("fecha_programada", { ascending: true }).order("numero").limit(limite);
  if (f.desde) q = q.gte("fecha_programada", f.desde);
  if (f.hasta) q = q.lte("fecha_programada", f.hasta);
  if (f.estado) q = q.eq("estado", f.estado);
  if (f.confirmacion) q = q.eq("confirmacion", f.confirmacion);
  if (f.pago) q = q.eq("pago_estado", f.pago);
  if (f.geo) q = q.eq("geo_estado", f.geo);
  const texto = f.q?.trim();
  if (texto) {
    const limpio = texto.replace(/[,()*%\\]/g, " ").slice(0, 60);
    const digitos = limpio.replace(/\D/g, "");
    const condiciones = [`numero.ilike.%${limpio}%`, `solicitante_nombre.ilike.%${limpio}%`, `destinatario_nombre.ilike.%${limpio}%`, `direccion.ilike.%${limpio}%`];
    if (digitos.length >= 6) condiciones.push(`solicitante_telefono.ilike.%${digitos}%`, `destinatario_telefono.ilike.%${digitos}%`);
    q = q.or(condiciones.join(","));
  }
  const r = await q;
  const e = traducirError(r.error);
  if (e) throw e;
  const filas = (r.data ?? []) as Omit<FilaPedidoLista, "ruta">[];
  const rutas = await rutasPendientesDe(sb, filas.map((x) => x.id));
  return filas.map((x) => ({ ...x, ruta: rutas.get(x.id) ?? null }));
}

async function rutasPendientesDe(sb: SupabaseClient, ids: string[]) {
  const mapa = new Map<string, { id: string; numero: string }>();
  if (!ids.length) return mapa;
  const par = await sb.from("paradas").select("pedido_id, ruta_id").in("pedido_id", ids).eq("estado", "pendiente");
  const e = traducirError(par.error);
  if (e) throw e;
  const rutaIds = [...new Set((par.data ?? []).map((p: { ruta_id: string }) => p.ruta_id))];
  if (!rutaIds.length) return mapa;
  const rr = await sb.from("rutas").select("id, numero").in("id", rutaIds);
  const nums = new Map((rr.data ?? []).map((r: { id: string; numero: string }) => [r.id, r.numero]));
  for (const p of (par.data ?? []) as { pedido_id: string; ruta_id: string }[]) mapa.set(p.pedido_id, { id: p.ruta_id, numero: nums.get(p.ruta_id) ?? "" });
  return mapa;
}

export interface DetallePedido {
  pedido: Record<string, unknown> & FilaPedidoLista & {
    solicitante_correo: string | null;
    mismo_receptor: boolean;
    destinatario_telefono: string;
    direccion: string;
    referencias: string | null;
    instrucciones: string | null;
    lat: number | null;
    lng: number | null;
    geo_fuente: string | null;
    geo_detalle: string | null;
    subtotal_neto: number;
    envases_neto: number;
    despacho_neto: number;
    precios_con_iva: boolean;
    subtotal_final: number | null;
    envases_final: number | null;
    despacho_final: number | null;
    neto: number;
    iva: number;
    monto_pagado: number;
    observaciones: string | null;
    notas_internas: string | null;
    confirmado_en: string | null;
    nota_confirmacion: string | null;
    cotizacion_id: string | null;
    ingresado_por: string | null;
    condiciones: Record<string, unknown> | null;
    entregado_en: string | null;
    recibido_por: string | null;
    motivo_anulacion: string | null;
  };
  lineas: { sku: string; nombre: string; cantidad: number; precio_unitario_neto: number; total_neto: number; precio_unitario_final: number | null; total_final: number | null; total_envases_final: number | null; retornable: boolean; envases_entregados: number; envases_comprados: number; total_envases_neto: number }[];
  comprobantes: { id: string; nombre_archivo: string; tipo_mime: string; tamano: number; monto_declarado: number | null; estado: string; nota_revision: string | null; subido_en: string; revisado_en: string | null }[];
  eventos: { id: number; tipo: string; detalle: Record<string, unknown>; actor_tipo: string; creado_en: string }[];
  intentos: { id: string; fecha: string; resultado: string; motivo: string | null; receptor: string | null; observaciones: string | null; nueva_fecha: string | null; registrado_en: string; revertido_en: string | null; motivo_reversion: string | null; ruta_id: string }[];
  rutasDeLaFecha: { id: string; numero: string; estado: string }[];
}

export async function obtenerDetallePedido(sb: SupabaseClient, id: string): Promise<DetallePedido> {
  const p = await sb.from("pedidos_domicilio").select("*").eq("id", id).maybeSingle();
  const e = traducirError(p.error);
  if (e) throw e;
  if (!p.data) throw new ErrorDatos(404, "Pedido no encontrado.");
  const ped = p.data as DetallePedido["pedido"];
  const [lin, comp, ev, int, rutasMap, rutasFecha] = await Promise.all([
    sb.from("lineas_pedido_domicilio").select("sku, nombre, cantidad, precio_unitario_neto, total_neto, precio_unitario_final, total_final, total_envases_final, retornable, envases_entregados, envases_comprados, total_envases_neto").eq("pedido_id", id).order("sku"),
    sb.from("comprobantes_pago").select("id, nombre_archivo, tipo_mime, tamano, monto_declarado, estado, nota_revision, subido_en, revisado_en").eq("pedido_id", id).order("subido_en"),
    sb.from("eventos_pedido").select("id, tipo, detalle, actor_tipo, creado_en").eq("pedido_id", id).order("id"),
    sb.from("intentos_entrega").select("id, fecha, resultado, motivo, receptor, observaciones, nueva_fecha, registrado_en, revertido_en, motivo_reversion, ruta_id").eq("pedido_id", id).order("registrado_en"),
    rutasPendientesDe(sb, [id]),
    sb.from("rutas").select("id, numero, estado").eq("fecha", ped.fecha_programada).in("estado", ["planificada", "en_reparto"]).order("numero"),
  ]);
  for (const r of [lin, comp, ev, int, rutasFecha]) {
    const er = traducirError(r.error);
    if (er) throw er;
  }
  return {
    pedido: { ...ped, ruta: rutasMap.get(id) ?? null },
    lineas: (lin.data ?? []) as DetallePedido["lineas"],
    comprobantes: (comp.data ?? []) as DetallePedido["comprobantes"],
    eventos: (ev.data ?? []) as DetallePedido["eventos"],
    intentos: (int.data ?? []) as DetallePedido["intentos"],
    rutasDeLaFecha: (rutasFecha.data ?? []) as DetallePedido["rutasDeLaFecha"],
  };
}

export interface PedidoFechaNoOperativa {
  id: string;
  numero: string;
  fecha_programada: string;
  motivo: string;
  confirmacion: string;
  solicitante_nombre: string;
  comuna: string;
  origen: string;
}

/**
 * Pedidos vigentes con una fecha que ya no es operativa (p. ej. sábados agendados antes del
 * cambio de horario). Solo para revisión: la fecha no se cambia automáticamente.
 */
export async function pedidosFechaNoOperativa(sb: SupabaseClient): Promise<PedidoFechaNoOperativa[]> {
  const r = await sb.rpc("pedidos_fecha_no_operativa");
  const e = traducirError(r.error);
  if (e) throw e;
  return (r.data ?? []) as PedidoFechaNoOperativa[];
}

/** Cotización de empresa aceptada que todavía no tiene pedido (ver cotizaciones_por_programar()). */
export interface CotizacionPorProgramar {
  id: string;
  folio: string;
  revision: number;
  cliente: string | null;
  comuna: string | null;
  direccion: string | null;
  telefono: string | null;
  fecha_cotizada: string | null;
  fecha_indicada: boolean;
  total: number;
  aceptada_en: string | null;
  motivo: string;
}

export async function cotizacionesPorProgramar(sb: SupabaseClient): Promise<CotizacionPorProgramar[]> {
  const r = await sb.rpc("cotizaciones_por_programar");
  const e = traducirError(r.error);
  if (e) throw e;
  return (r.data ?? []) as CotizacionPorProgramar[];
}

/** Pedido generado por una cotización (null si aún no tiene). */
export async function pedidoDeCotizacion(sb: SupabaseClient, cotizacionId: string): Promise<{ id: string; numero: string; fecha_programada: string; estado: string } | null> {
  const r = await sb.from("pedidos_domicilio").select("id, numero, fecha_programada, estado").eq("cotizacion_id", cotizacionId).maybeSingle();
  const e = traducirError(r.error);
  if (e) throw e;
  return r.data as { id: string; numero: string; fecha_programada: string; estado: string } | null;
}

export async function contarPendientes(sb: SupabaseClient) {
  const base = () => sb.from("pedidos_domicilio").select("id", { count: "exact", head: true }).eq("estado", "SOLICITADO");
  const [porConfirmar, enRevision, sinUbicar] = await Promise.all([
    base().eq("confirmacion", "pendiente"),
    base().eq("pago_estado", "en_revision"),
    base().neq("geo_estado", "ubicado"),
  ]);
  return { porConfirmar: porConfirmar.count ?? 0, enRevision: enRevision.count ?? 0, sinUbicar: sinUbicar.count ?? 0 };
}
