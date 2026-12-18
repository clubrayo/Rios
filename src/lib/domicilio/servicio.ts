import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { COBERTURAS_DEMO, EMPRESA_DEMO, HORARIO_ATENCION, PRECIOS_HOGAR, PRODUCTOS_DEMO, REGLAS_DEMO } from "../datos/demo";
import type { HorarioSemana } from "../chile/horario-semana";
import { clienteAnonimo } from "../supabase/servidor";
import { ErrorDatos, traducirError } from "../portal/repo";
import { calcularPedido, type ContextoCalculo } from "./calculo";
import { fechasDisponibles } from "./calendario";
import { aRpcPedido, type PedidoDomicilioEntrada } from "./esquema";
import type { ConfigDomicilio, DatosPaginaDomicilio, FechaOfrecida, MedioPago, ProductoDomicilio, ResultadoCalculo } from "./tipos";

export const CONFIG_DOMICILIO_DEFECTO: ConfigDomicilio = {
  habilitado: true,
  mediosPago: [],
  despacharConPagoPendiente: true,
  montoMinimoNeto: 0,
  unidadesMinimas: 0,
  maxUnidadesPorPedido: 100,
  capacidadDiariaUnidades: null,
  maxPendientesPorTelefono: 3,
  diasReservaMax: 30,
  depositoDireccion: null,
  depositoLat: null,
  depositoLng: null,
  regresarAlDeposito: true,
};

/** Configuración real informada el 26-10-2026 (la usa el modo DEMO). */
export const CONFIG_DOMICILIO_DEMO: ConfigDomicilio = {
  ...CONFIG_DOMICILIO_DEFECTO,
  unidadesMinimas: 4,
  depositoDireccion: "Manantiales 6059, Quinta Normal",
};

export function modoDatos(): "demo" | "supabase" {
  return process.env.MODO_DATOS === "supabase" ? "supabase" : "demo";
}

/** Cliente anónimo para el formulario público; null si no hay base configurada o el modo es DEMO. */
function clientePublico(): SupabaseClient | null {
  return modoDatos() === "supabase" ? clienteAnonimo() : null;
}

const PRODUCTOS_DEMO_DOMICILIO: ProductoDomicilio[] = PRODUCTOS_DEMO.map((p) => {
  const hogar = PRECIOS_HOGAR[p.sku];
  return {
    id: p.id,
    sku: p.sku,
    nombre: p.nombre,
    categoria: p.categoria,
    cuentaMinimo: p.cuentaMinimo,
    presentacion: p.presentacion ?? null,
    descripcion: p.descripcion,
    // Precio final a domicilio; los dispensadores aún no tienen precio a domicilio.
    precioFinal: hogar?.precioFinal ?? null,
    activo: p.activo,
    ventaDomicilio: true,
    retornable: !!hogar,
    precioEnvaseFinal: hogar?.envaseFinal ?? null,
    unidadesCarga: 1,
  };
});

function datosDemo(ahora: Date): DatosPaginaDomicilio {
  const r = REGLAS_DEMO;
  return {
    modo: "demo",
    recibePedidos: false,
    productos: PRODUCTOS_DEMO_DOMICILIO,
    // Solo las comunas con reparto llegan al formulario público.
    coberturas: COBERTURAS_DEMO.filter((c) => c.activa),
    config: CONFIG_DOMICILIO_DEMO,
    mediosPago: r.mediosPago as MedioPago[],
    tasaIva: r.tasaIva,
    horarioReparto: r.horarioEntrega ?? {},
    anticipacionHoras: r.anticipacionHoras,
    calendarioConfirmado: true,
    atencion: HORARIO_ATENCION,
    feriados: r.fechasSinEntrega,
    zonaHoraria: r.zonaHoraria,
    fechas: fechasDisponibles(ahora, {
      diasEntrega: r.diasEntrega, sinEntrega: r.fechasSinEntrega, extra: [], horario: r.horarioEntrega ?? null,
      anticipacionHoras: r.anticipacionHoras, horaFinEntrega: r.horaFinEntrega, zona: r.zonaHoraria,
    }, CONFIG_DOMICILIO_DEMO.diasReservaMax),
    hayDatosTransferencia: false,
    telefono: EMPRESA_DEMO.telefono,
    whatsapp: EMPRESA_DEMO.whatsapp,
  };
}

interface FilaConfigDom {
  habilitado: boolean;
  medios_pago: MedioPago[];
  despachar_con_pago_pendiente: boolean;
  monto_minimo_neto: number;
  unidades_minimas: number;
  max_unidades_por_pedido: number;
  capacidad_diaria_unidades: number | string | null;
  max_pendientes_por_telefono: number;
  dias_reserva_max: number;
  deposito_direccion: string | null;
  deposito_lat: number | string | null;
  deposito_lng: number | string | null;
  regresar_al_deposito: boolean;
}

const num = (x: number | string | null | undefined) => (x === null || x === undefined ? null : Number(x));

export function aConfigDomicilio(f: FilaConfigDom): ConfigDomicilio {
  return {
    habilitado: f.habilitado,
    mediosPago: f.medios_pago ?? [],
    despacharConPagoPendiente: f.despachar_con_pago_pendiente,
    montoMinimoNeto: Number(f.monto_minimo_neto),
    unidadesMinimas: f.unidades_minimas,
    maxUnidadesPorPedido: f.max_unidades_por_pedido,
    capacidadDiariaUnidades: num(f.capacidad_diaria_unidades),
    maxPendientesPorTelefono: f.max_pendientes_por_telefono,
    diasReservaMax: f.dias_reserva_max,
    depositoDireccion: f.deposito_direccion,
    depositoLat: num(f.deposito_lat),
    depositoLng: num(f.deposito_lng),
    regresarAlDeposito: f.regresar_al_deposito,
  };
}

export const COLUMNAS_PRODUCTO = "sku, nombre, categoria, descripcion, presentacion, precio_neto, es_precio_demo, activo, retornable, precio_envase_neto, precio_domicilio, precio_envase_domicilio, unidades_carga, venta_domicilio, orden, categorias_producto(cuenta_minimo_bidones)";

export interface FilaProductoDom {
  sku: string;
  nombre: string;
  categoria: string;
  descripcion: string | null;
  presentacion?: string | null;
  categorias_producto?: { cuenta_minimo_bidones: boolean } | { cuenta_minimo_bidones: boolean }[] | null;
  precio_neto: number | null;
  es_precio_demo: boolean;
  activo: boolean;
  retornable: boolean;
  precio_envase_neto: number | null;
  precio_domicilio: number | null;
  precio_envase_domicilio: number | null;
  unidades_carga: number | string;
  venta_domicilio: boolean;
}

export function aProductoDomicilio(f: FilaProductoDom): ProductoDomicilio {
  return {
    id: f.sku.toLowerCase(),
    sku: f.sku,
    nombre: f.nombre,
    categoria: f.categoria,
    cuentaMinimo: (Array.isArray(f.categorias_producto) ? f.categorias_producto[0] : f.categorias_producto)?.cuenta_minimo_bidones ?? f.categoria === "bidon",
    presentacion: f.presentacion ?? null,
    descripcion: f.descripcion ?? "",
    precioFinal: num(f.precio_domicilio),
    activo: f.activo,
    ventaDomicilio: f.venta_domicilio,
    retornable: f.retornable,
    precioEnvaseFinal: f.retornable ? num(f.precio_envase_domicilio) : null,
    unidadesCarga: Number(f.unidades_carga),
  };
}

async function datosSupabase(sb: SupabaseClient): Promise<DatosPaginaDomicilio> {
  const hoy = new Date().toISOString().slice(0, 10);
  const [prod, cob, cfg, cdom, fechas, banco, fer] = await Promise.all([
    sb.from("productos").select(COLUMNAS_PRODUCTO).eq("activo", true).order("orden"),
    sb.from("cobertura_comunas").select("comuna, costo_despacho_neto, activa").order("comuna"),
    sb.from("configuracion").select("tasa_iva, horario_reparto, horario_atencion_telefonica, anticipacion_horas, medios_pago, calendario_confirmado, telefono, whatsapp, zona_horaria").eq("id", 1).single(),
    sb.from("configuracion_domicilio").select("*").eq("id", 1).single(),
    sb.rpc("fechas_disponibles", { p_dias: 21 }),
    sb.rpc("hay_datos_transferencia"),
    sb.from("fechas_sin_entrega").select("fecha").gte("fecha", hoy).order("fecha").limit(120),
  ]);
  for (const r of [prod, cob, cfg, cdom, fechas, banco, fer]) {
    const e = traducirError(r.error);
    if (e) throw e;
  }
  const c = cfg.data as Record<string, unknown>;
  const config = aConfigDomicilio(cdom.data as FilaConfigDom);
  const generales = (c.medios_pago as MedioPago[]) ?? [];
  return {
    modo: "supabase",
    recibePedidos: config.habilitado,
    productos: (prod.data as FilaProductoDom[]).map(aProductoDomicilio).filter((p) => p.ventaDomicilio),
    coberturas: (cob.data as { comuna: string; costo_despacho_neto: number; activa: boolean }[]).map((x) => ({
      comuna: x.comuna, costoDespachoNeto: Number(x.costo_despacho_neto), activa: x.activa,
    })).filter((c) => c.activa),
    config,
    mediosPago: config.mediosPago.length ? config.mediosPago : generales,
    tasaIva: Number(c.tasa_iva),
    horarioReparto: (c.horario_reparto as HorarioSemana | null) ?? {},
    anticipacionHoras: c.anticipacion_horas as number,
    calendarioConfirmado: c.calendario_confirmado as boolean,
    atencion: (c.horario_atencion_telefonica as HorarioSemana | null) ?? null,
    feriados: ((fer.data ?? []) as { fecha: string }[]).map((x) => x.fecha),
    zonaHoraria: (c.zona_horaria as string | null) ?? "America/Santiago",
    fechas: (fechas.data as { fecha: string; disponible: boolean; motivo: string | null }[]).map((f) => ({ fecha: f.fecha, disponible: f.disponible, motivo: f.motivo })),
    hayDatosTransferencia: banco.data === true,
    telefono: c.telefono as string,
    whatsapp: (c.whatsapp as string).replace(/\D/g, ""),
  };
}

export async function datosPaginaDomicilio(ahora = new Date()): Promise<DatosPaginaDomicilio> {
  const sb = clientePublico();
  if (modoDatos() === "supabase" && !sb) throw new Error("MODO_DATOS=supabase requiere NEXT_PUBLIC_SUPABASE_URL y NEXT_PUBLIC_SUPABASE_ANON_KEY.");
  return sb ? datosSupabase(sb) : datosDemo(ahora);
}

export async function fechasPublicas(ahora = new Date()): Promise<FechaOfrecida[]> {
  return (await datosPaginaDomicilio(ahora)).fechas;
}

/** Cotiza en el servidor: con base, la función SQL; en DEMO, la réplica en TypeScript. */
export async function cotizarDomicilio(lineas: unknown, comuna: string): Promise<ResultadoCalculo> {
  const sb = clientePublico();
  if (sb) {
    const r = await sb.rpc("cotizar_pedido_domicilio", { p_lineas: lineas, p_comuna: comuna });
    const e = traducirError(r.error);
    if (e) throw e;
    return r.data as ResultadoCalculo;
  }
  const d = datosDemo(new Date());
  const ctx: ContextoCalculo = { productos: d.productos, coberturas: d.coberturas, config: d.config, tasaIva: d.tasaIva };
  return calcularPedido(lineas, comuna, ctx);
}

export interface PedidoCreado {
  ok: true;
  repetido: boolean;
  numero: string;
  token?: string;
  total: number;
  fechaProgramada: string;
  medioPago: MedioPago;
}

/** Crea el pedido. En modo DEMO no hay dónde guardarlo: se informa con 503. */
export async function crearPedidoDomicilio(p: PedidoDomicilioEntrada): Promise<PedidoCreado> {
  const sb = clientePublico();
  if (!sb) throw new ErrorDatos(503, "Los pedidos en línea se habilitan cuando el sitio se conecte a la base de datos. Mientras tanto, pide por WhatsApp o teléfono.");
  const r = await sb.rpc("crear_pedido_domicilio", { p: aRpcPedido(p) });
  const e = traducirError(r.error);
  if (e) throw e;
  return r.data as PedidoCreado;
}

export interface SeguimientoPedido {
  numero: string;
  creadoEn: string;
  estado: string;
  confirmacion: string;
  pagoEstado: string;
  medioPago: MedioPago;
  fechaSolicitada: string;
  fechaProgramada: string;
  total: number;
  montoPagado: number;
  comuna: string;
  lineas: { nombre: string; cantidad: number }[];
  comprobantes: { nombre: string; estado: string; subidoEn: string }[];
  transferencia: { banco: string; tipoCuenta: string | null; numeroCuenta: string; titular: string | null; rut: string | null; correo: string | null } | null;
}

export async function consultarSeguimiento(numero: string, token: string): Promise<SeguimientoPedido | null> {
  const sb = clientePublico();
  if (!sb) return null;
  const r = await sb.rpc("consultar_pedido_publico", { p_numero: numero, p_token: token });
  const e = traducirError(r.error);
  if (e) throw e;
  return (r.data as SeguimientoPedido | null) ?? null;
}

export async function subirComprobantePublico(a: { numero: string; token: string; nombre: string; tipo: string; contenido: Uint8Array; monto: number | null }) {
  const sb = clientePublico();
  if (!sb) throw new ErrorDatos(503, "La carga de comprobantes requiere la base de datos.");
  const r = await sb.rpc("subir_comprobante", {
    p_numero: a.numero, p_token: a.token, p_nombre: a.nombre, p_tipo: a.tipo,
    p_contenido_b64: Buffer.from(a.contenido).toString("base64"), p_monto: a.monto,
  });
  const e = traducirError(r.error);
  if (e) throw e;
  return r.data as { ok: true; repetido: boolean };
}
