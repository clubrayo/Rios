import "server-only";
import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";
import type { Cobertura, Producto, ReglasComerciales } from "../pricing/types";
import type { HorarioSemana } from "../chile/horario-semana";
import type { Destinatario, Emisor, EstadoCotizacion, SnapshotCotizacion } from "../cotizacion-formal/tipos";
import type { Borrador } from "../cotizacion-formal/esquema";

/** Error con código HTTP sugerido a partir del error de la base. */
export class ErrorDatos extends Error {
  constructor(public estado: number, mensaje: string) {
    super(mensaje);
  }
}

export function traducirError(e: PostgrestError | null | undefined): ErrorDatos | null {
  if (!e) return null;
  const estado =
    e.code === "42501" ? 403
    : e.code === "P0002" || e.code === "PGRST116" ? 404
    : e.code === "RM409" ? 409 // cambió mientras se completaba (precio, disponibilidad o versión del producto)
    : e.code === "23505" ? 409
    : e.code === "23514" || e.code === "22023" || e.code === "22P02" ? 400
    : e.code === "P0001" ? 422
    : 500;
  const mensaje =
    e.code === "23505" ? (e.message.startsWith("Ya existe") ? e.message : "Ya existe un registro con esos datos (por ejemplo, el mismo RUT).")
    : e.code === "23514" ? "Algún dato no es válido."
    : estado === 500 ? "Error al consultar la base de datos."
    : e.message;
  return new ErrorDatos(estado, mensaje);
}

function exigir<T>(r: { data: T | null; error: PostgrestError | null }): T {
  const err = traducirError(r.error);
  if (err) throw err;
  if (r.data === null) throw new ErrorDatos(404, "No encontrado.");
  return r.data;
}

/** El id público de un producto es su SKU en minúsculas (igual en modo DEMO y con base de datos). */
export const idProducto = (sku: string) => sku.toLowerCase();

interface FilaProducto {
  id?: string;
  sku: string;
  nombre: string;
  categoria: Producto["categoria"];
  descripcion: string | null;
  precio_neto: number | null;
  es_precio_demo: boolean;
  activo: boolean;
  controla_stock: boolean;
  stock_disponible: number;
  orden: number;
  venta_empresas?: boolean;
  presentacion?: string | null;
  categorias_producto?: { nombre: string; cuenta_minimo_bidones: boolean } | { nombre: string; cuenta_minimo_bidones: boolean }[] | null;
}

const unaCategoria = (c: FilaProducto["categorias_producto"]) => (Array.isArray(c) ? c[0] : c) ?? null;

export function aProducto(f: FilaProducto): Producto & { descripcion: string } {
  return {
    id: idProducto(f.sku),
    sku: f.sku,
    nombre: f.nombre,
    categoria: f.categoria,
    descripcion: f.descripcion ?? "",
    precioNeto: f.precio_neto === null ? null : Number(f.precio_neto),
    esPrecioDemo: f.es_precio_demo,
    activo: f.activo,
    controlaStock: f.controla_stock,
    stockDisponible: f.stock_disponible,
    ventaEmpresas: f.venta_empresas ?? true,
    cuentaMinimo: unaCategoria(f.categorias_producto)?.cuenta_minimo_bidones ?? f.categoria === "bidon",
    categoriaNombre: unaCategoria(f.categorias_producto)?.nombre ?? f.categoria,
    presentacion: f.presentacion ?? null,
  };
}

interface FilaConfig {
  razon_social: string;
  nombre_fantasia: string;
  rut: string;
  giro: string;
  direccion: string;
  telefono: string;
  whatsapp: string;
  correos_ventas: string[];
  sitio_web: string | null;
  tasa_iva: number | string;
  vigencia_cotizacion_dias: number;
  anticipacion_horas: number;
  anticipacion_cambio_horas?: number;
  hora_inicio_entrega: number;
  hora_fin_entrega: number;
  dias_entrega: number[];
  horario_reparto?: HorarioSemana | null;
  pedido_minimo_neto: number;
  pedido_minimo_unidades: number;
  agente_max_unidades_linea: number;
  agente_max_neto: number;
  medios_pago: string[];
  plazo_credito_dias: number;
  permitir_precios_demo: boolean;
  zona_horaria: string;
}

export function aReglas(c: FilaConfig, fechasSinEntrega: string[]): ReglasComerciales {
  return {
    tasaIva: Number(c.tasa_iva),
    vigenciaDias: c.vigencia_cotizacion_dias,
    anticipacionHoras: c.anticipacion_horas,
    horaInicioEntrega: c.hora_inicio_entrega,
    horaFinEntrega: c.hora_fin_entrega,
    horarioEntrega: c.horario_reparto ?? null,
    diasEntrega: c.dias_entrega,
    fechasSinEntrega,
    pedidoMinimoNeto: Number(c.pedido_minimo_neto),
    pedidoMinimoUnidades: c.pedido_minimo_unidades,
    cantidadMaximaAutonomaPorLinea: c.agente_max_unidades_linea,
    montoMaximoAutonomoNeto: Number(c.agente_max_neto),
    mediosPago: c.medios_pago,
    plazoCreditoDias: c.plazo_credito_dias,
    permitirPreciosDemo: c.permitir_precios_demo,
    zonaHoraria: c.zona_horaria,
  };
}

export async function leerConfiguracion(sb: SupabaseClient): Promise<FilaConfig> {
  return exigir(await sb.from("configuracion").select("*").eq("id", 1).single<FilaConfig>());
}

export async function cargarCatalogo(sb: SupabaseClient, soloActivos = true) {
  let q = sb.from("productos").select("sku,nombre,categoria,descripcion,precio_neto,es_precio_demo,activo,controla_stock,stock_disponible,orden,venta_empresas,presentacion,categorias_producto(nombre,cuenta_minimo_bidones)").order("orden");
  if (soloActivos) q = q.eq("activo", true);
  const [prod, cob, conf, fse] = await Promise.all([
    q.returns<FilaProducto[]>(),
    sb.from("cobertura_comunas").select("comuna,costo_despacho_neto,activa").returns<{ comuna: string; costo_despacho_neto: number; activa: boolean }[]>(),
    leerConfiguracion(sb),
    sb.from("fechas_sin_entrega").select("fecha").returns<{ fecha: string }[]>(),
  ]);
  const productos = exigir(prod).map(aProducto);
  const coberturas: Cobertura[] = exigir(cob).map((c) => ({ comuna: c.comuna, costoDespachoNeto: Number(c.costo_despacho_neto), activa: c.activa }));
  const reglas = aReglas(conf, exigir(fse).map((f) => f.fecha));
  return { productos, coberturas, reglas, configuracion: conf };
}

export interface ConfigCotizacion {
  condiciones_generales: string | null;
  observaciones_defecto: string | null;
  banco: string | null;
  tipo_cuenta: string | null;
  numero_cuenta: string | null;
  titular_cuenta: string | null;
  rut_titular: string | null;
  correo_pagos: string | null;
}

export async function leerConfigCotizacion(sb: SupabaseClient): Promise<ConfigCotizacion> {
  return exigir(
    await sb
      .from("configuracion_cotizacion")
      .select("condiciones_generales,observaciones_defecto,banco,tipo_cuenta,numero_cuenta,titular_cuenta,rut_titular,correo_pagos")
      .eq("id", 1)
      .single<ConfigCotizacion>(),
  );
}

export async function cargarEmisor(sb: SupabaseClient): Promise<Emisor> {
  const [c, cc] = await Promise.all([leerConfiguracion(sb), leerConfigCotizacion(sb)]);
  const hayBanco = cc.banco || cc.numero_cuenta;
  return {
    razonSocial: c.razon_social,
    nombreFantasia: c.nombre_fantasia,
    rut: c.rut,
    giro: c.giro,
    direccion: c.direccion,
    telefono: c.telefono,
    correos: c.correos_ventas.filter((x) => x.toLowerCase().startsWith("ventas")).length
      ? c.correos_ventas.filter((x) => x.toLowerCase().startsWith("ventas"))
      : c.correos_ventas,
    sitioWeb: c.sitio_web,
    condicionesGenerales: cc.condiciones_generales,
    datosBancarios: hayBanco
      ? { banco: cc.banco, tipoCuenta: cc.tipo_cuenta, numeroCuenta: cc.numero_cuenta, titular: cc.titular_cuenta, rutTitular: cc.rut_titular, correoPagos: cc.correo_pagos }
      : null,
  };
}

// ---------- Directorio ----------
export interface FilaDirectorio {
  id: string;
  tipo: "empresa" | "persona";
  razon_social: string | null;
  nombre_fantasia: string | null;
  nombre_contacto: string | null;
  rut: string | null;
  correo: string | null;
  telefono: string | null;
  comuna: string | null;
  canal_origen: Destinatario["canal_origen"];
  enrolado: boolean;
  actualizado_en: string;
}

export async function buscarDirectorio(sb: SupabaseClient, q: string, limite = 30): Promise<FilaDirectorio[]> {
  const r = await sb.rpc("buscar_directorio", { q: q.slice(0, 80), limite });
  return exigir(r as { data: FilaDirectorio[] | null; error: PostgrestError | null });
}

const COLS_DEST = "id,tipo,rut,razon_social,nombre_fantasia,nombre_contacto,giro,correo,telefono,direccion,comuna,canal_origen,credito_autorizado,creado_en,actualizado_en,creado_por";

export type DestinatarioDetalle = Destinatario & { creado_en: string; actualizado_en: string; creado_por: string | null };

export async function obtenerDestinatario(sb: SupabaseClient, id: string): Promise<DestinatarioDetalle> {
  return exigir(await sb.from("empresas").select(COLS_DEST).eq("id", id).maybeSingle<DestinatarioDetalle>());
}

export async function cuentasVinculadas(sb: SupabaseClient, empresaId: string) {
  return exigir(await sb.from("miembros_empresa").select("user_id,rol,creado_en").eq("empresa_id", empresaId).returns<{ user_id: string; rol: string; creado_en: string }[]>());
}

export async function buscarPorRut(sb: SupabaseClient, rut: string) {
  return exigir(await sb.from("empresas").select("id,razon_social,nombre_contacto").eq("rut", rut).returns<{ id: string; razon_social: string | null; nombre_contacto: string | null }[]>());
}

export async function crearDestinatario(sb: SupabaseClient, datos: Record<string, unknown>): Promise<{ id: string }> {
  return exigir(await sb.from("empresas").insert(datos).select("id").single<{ id: string }>());
}

export async function actualizarDestinatario(sb: SupabaseClient, id: string, datos: Record<string, unknown>) {
  return exigir(await sb.from("empresas").update(datos).eq("id", id).select("id").maybeSingle<{ id: string }>());
}

// ---------- Cotizaciones ----------
export interface FilaCotizacion {
  id: string;
  folio: string | null;
  revision: number;
  revision_de: string | null;
  estado: EstadoCotizacion;
  empresa_id: string;
  solicitud_id: string | null;
  borrador: Borrador;
  subtotal_neto: number | null;
  descuento_neto: number | null;
  despacho_neto: number | null;
  neto_afecto: number | null;
  tasa_iva: number | null;
  iva: number | null;
  total: number | null;
  fecha_emision: string | null;
  valida_hasta: string | null;
  snapshot: SnapshotCotizacion | null;
  creado_por: string | null;
  creado_en: string;
  actualizado_por: string | null;
  actualizado_en: string;
  emitida_por: string | null;
  emitida_en: string | null;
  enviada_en: string | null;
  respondida_en: string | null;
}

export type FilaCotizacionLista = Pick<FilaCotizacion, "id" | "folio" | "revision" | "estado" | "empresa_id" | "total" | "fecha_emision" | "valida_hasta" | "creado_en" | "actualizado_en"> & {
  empresas: { razon_social: string | null; nombre_contacto: string | null; rut: string | null } | null;
};

export async function listarCotizaciones(sb: SupabaseClient, f: { empresaId?: string; estado?: string; limite?: number } = {}): Promise<FilaCotizacionLista[]> {
  let q = sb
    .from("cotizaciones")
    .select("id,folio,revision,estado,empresa_id,total,fecha_emision,valida_hasta,creado_en,actualizado_en,empresas(razon_social,nombre_contacto,rut)")
    .order("actualizado_en", { ascending: false })
    .limit(f.limite ?? 100);
  if (f.empresaId) q = q.eq("empresa_id", f.empresaId);
  if (f.estado) q = q.eq("estado", f.estado);
  return exigir(await q.returns<FilaCotizacionLista[]>());
}

export async function obtenerCotizacion(sb: SupabaseClient, id: string): Promise<FilaCotizacion> {
  return exigir(await sb.from("cotizaciones").select("*").eq("id", id).maybeSingle<FilaCotizacion>());
}

export async function revisionesDeFolio(sb: SupabaseClient, folio: string) {
  return exigir(await sb.from("cotizaciones").select("id,revision,estado,total,fecha_emision").eq("folio", folio).order("revision").returns<{ id: string; revision: number; estado: EstadoCotizacion; total: number | null; fecha_emision: string | null }[]>());
}

export interface FilaEvento {
  id: number;
  tipo: string;
  actor: string | null;
  detalle: Record<string, unknown>;
  creado_en: string;
}

export async function eventosCotizacion(sb: SupabaseClient, id: string): Promise<FilaEvento[]> {
  return exigir(await sb.from("eventos_cotizacion").select("id,tipo,actor,detalle,creado_en").eq("cotizacion_id", id).order("id", { ascending: false }).returns<FilaEvento[]>());
}

export async function registrarEvento(sb: SupabaseClient, cotizacionId: string, actor: string, tipo: string, detalle: Record<string, unknown> = {}) {
  const r = await sb.from("eventos_cotizacion").insert({ cotizacion_id: cotizacionId, tipo, detalle, actor });
  const err = traducirError(r.error);
  if (err) throw err;
}

export async function crearBorrador(sb: SupabaseClient, empresaId: string, borrador: Borrador, totales: Record<string, number> | null, solicitudId: string | null) {
  return exigir(
    await sb
      .from("cotizaciones")
      .insert({ empresa_id: empresaId, borrador, solicitud_id: solicitudId, ...columnasTotales(totales) })
      .select("id")
      .single<{ id: string }>(),
  );
}

export function columnasTotales(t: Record<string, number> | null) {
  return {
    subtotal_neto: t?.subtotalNeto ?? null,
    descuento_neto: t?.descuentoNeto ?? null,
    despacho_neto: t?.despachoNeto ?? null,
    neto_afecto: t?.netoAfecto ?? null,
    tasa_iva: t?.tasaIva ?? null,
    iva: t?.iva ?? null,
    total: t?.total ?? null,
  };
}

export async function guardarBorrador(sb: SupabaseClient, id: string, borrador: Borrador, totales: Record<string, number> | null) {
  return exigir(
    await sb
      .from("cotizaciones")
      .update({ borrador, ...columnasTotales(totales) })
      .eq("id", id)
      .eq("estado", "borrador")
      .select("id")
      .maybeSingle<{ id: string }>(),
  );
}

export async function rpc<T>(sb: SupabaseClient, fn: string, args: Record<string, unknown>): Promise<T> {
  const r = await sb.rpc(fn, args);
  return exigir(r as { data: T | null; error: PostgrestError | null });
}

// ---------- Solicitudes ----------
export interface FilaSolicitud {
  id: string;
  empresa_id: string;
  user_id: string;
  datos: Record<string, unknown>;
  comentario: string | null;
  estado: string;
  cotizacion_id: string | null;
  creado_en: string;
  empresas?: { razon_social: string | null; nombre_contacto: string | null; rut: string | null } | null;
}

export async function listarSolicitudes(sb: SupabaseClient, estado?: string): Promise<FilaSolicitud[]> {
  let q = sb.from("solicitudes_cotizacion").select("*,empresas(razon_social,nombre_contacto,rut)").order("creado_en", { ascending: false }).limit(100);
  if (estado) q = q.eq("estado", estado);
  return exigir(await q.returns<FilaSolicitud[]>());
}

export interface FilaVinculo {
  id: string;
  user_id: string;
  empresa_id: string;
  datos: Record<string, unknown>;
  estado: string;
  creado_en: string;
  empresas?: { razon_social: string | null; nombre_contacto: string | null; rut: string | null } | null;
}

export async function listarVinculos(sb: SupabaseClient, estado = "pendiente"): Promise<FilaVinculo[]> {
  return exigir(await sb.from("solicitudes_vinculo").select("*,empresas(razon_social,nombre_contacto,rut)").eq("estado", estado).order("creado_en").returns<FilaVinculo[]>());
}
