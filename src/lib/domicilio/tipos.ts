/**
 * Tipos de los pedidos a domicilio (Etapa 4).
 * Los montos son CLP enteros. A domicilio los precios son FINALES (IVA incluido);
 * para empresas, netos + IVA.
 */
import type { HorarioSemana } from "../chile/horario-semana";

export type EstadoPedido = "SOLICITADO" | "ENTREGADO" | "ANULADO" | "CAMBIO_DE_FECHA" | "NO_ENTREGADO";
export type Confirmacion = "pendiente" | "confirmado";
export type MetodoConfirmacion = "comprobante" | "telefono" | "cotizacion";
export type PagoEstado = "pendiente" | "en_revision" | "pagado" | "rechazado";
export type MedioPago = "transferencia" | "efectivo";
export type GeoEstado = "pendiente" | "ubicado" | "no_localizable";

/**
 * Producto tal como lo ve el pedido a domicilio. Los precios a domicilio son FINALES
 * (IVA incluido), a diferencia de los de empresas, que son netos + IVA.
 */
export interface ProductoDomicilio {
  id: string; // sku en minúsculas
  sku: string;
  nombre: string;
  /** Código de categoría ("bidon", "dispensador", "accesorio" o una creada en Portal › Productos). */
  categoria: string;
  /** Sus unidades cuentan para el mínimo de bidones. Ausente = solo "bidon". */
  cuentaMinimo?: boolean;
  /** Presentación o capacidad (p. ej. "20 L"). */
  presentacion?: string | null;
  descripcion: string;
  /** Precio final a domicilio (IVA incluido). null = sin precio a domicilio (por confirmar). */
  precioFinal: number | null;
  activo: boolean;
  ventaDomicilio: boolean;
  /** Si es true, el cliente entrega un envase vacío por cada bidón o compra el envase nuevo. */
  retornable: boolean;
  /** Precio final del envase nuevo a domicilio. null = no se vende: recambio obligatorio. */
  precioEnvaseFinal: number | null;
  /** Espacio que ocupa en el vehículo (1 = un bidón de 20 L, por defecto). */
  unidadesCarga: number;
}

export interface CoberturaDomicilio {
  comuna: string;
  costoDespachoNeto: number;
  activa: boolean;
}

/** Configuración de pedidos a domicilio (tabla configuracion_domicilio). */
export interface ConfigDomicilio {
  habilitado: boolean;
  /** Vacío = se usan los medios de pago generales. */
  mediosPago: MedioPago[];
  despacharConPagoPendiente: boolean;
  montoMinimoNeto: number;
  /** Mínimo de bidones (de cualquier formato) por pedido. */
  unidadesMinimas: number;
  maxUnidadesPorPedido: number;
  capacidadDiariaUnidades: number | null;
  maxPendientesPorTelefono: number;
  diasReservaMax: number;
  depositoDireccion: string | null;
  depositoLat: number | null;
  depositoLng: number | null;
  regresarAlDeposito: boolean;
}

/** Horario de atención telefónica por día (para confirmar pedidos). null o vacío = no configurado. */
export type HorarioAtencion = HorarioSemana | null;

export interface LineaEntrada {
  productoId: string;
  cantidad: number;
  /** Solo para productos retornables: cuántos envases vacíos entrega el cliente (por defecto, todos). */
  envasesEntregados?: number;
}

/** Línea calculada con precios FINALES (IVA incluido). */
export interface LineaCalculada {
  productoId: string;
  sku: string;
  nombre: string;
  cantidad: number;
  precioUnitario: number;
  total: number;
  retornable: boolean;
  envasesEntregados: number;
  envasesComprados: number;
  precioEnvase: number | null;
  totalEnvases: number;
  unidadesCarga: number;
}

export interface CalculoPedido {
  ok: true;
  preciosConIva: true;
  lineas: LineaCalculada[];
  /** Montos finales (IVA incluido). */
  subtotal: number;
  envases: number;
  despacho: number;
  total: number;
  /** Desglose: neto e IVA contenidos en el total. */
  subtotalNeto: number;
  envasesNeto: number;
  despachoNeto: number;
  neto: number;
  tasaIva: number;
  iva: number;
  unidades: number;
  carga: number;
}

export type ResultadoCalculo = CalculoPedido | { ok: false; errores: string[] };

export interface FechaOfrecida {
  fecha: string; // YYYY-MM-DD
  disponible: boolean;
  motivo: string | null;
}

/** Datos públicos que necesita la página de pedidos. */
export interface DatosPaginaDomicilio {
  modo: "demo" | "supabase";
  /** true si se pueden guardar pedidos (requiere base de datos). */
  recibePedidos: boolean;
  productos: ProductoDomicilio[];
  coberturas: CoberturaDomicilio[];
  config: ConfigDomicilio;
  mediosPago: MedioPago[];
  tasaIva: number;
  /** Ventana de reparto por día (define los días de reparto). */
  horarioReparto: HorarioSemana;
  anticipacionHoras: number;
  calendarioConfirmado: boolean;
  atencion: HorarioAtencion;
  /** Feriados próximos (sin atención ni reparto) para avisar cuándo se atiende un pedido. */
  feriados: string[];
  zonaHoraria: string;
  fechas: FechaOfrecida[];
  /** Si la empresa cargó datos bancarios (se muestran solo en el seguimiento del pedido). */
  hayDatosTransferencia: boolean;
  telefono: string;
  whatsapp: string;
}

export const ETIQUETA_ESTADO: Record<EstadoPedido, string> = {
  SOLICITADO: "Solicitado",
  ENTREGADO: "Entregado",
  ANULADO: "Anulado",
  CAMBIO_DE_FECHA: "Cambio de fecha",
  NO_ENTREGADO: "No entregado",
};

export const ETIQUETA_PAGO: Record<PagoEstado, string> = {
  pendiente: "Pago pendiente",
  en_revision: "Comprobante en revisión",
  pagado: "Pagado",
  rechazado: "Comprobante rechazado",
};

export const ETIQUETA_MEDIO: Record<MedioPago, string> = {
  transferencia: "Transferencia",
  efectivo: "Efectivo",
};
