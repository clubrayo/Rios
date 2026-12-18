/**
 * Tipos del motor de cotizaciones.
 * Todos los montos son pesos chilenos (CLP) enteros, sin decimales.
 * Los precios de catálogo son NETOS; el IVA se agrega al final.
 */

export type Frecuencia = "puntual" | "semanal" | "quincenal" | "mensual";

/** Código de categoría: "bidon", "dispensador", "accesorio" o una creada por el propietario (Portal › Productos). */
export type CategoriaProducto = string;

export interface Producto {
  id: string;
  sku: string;
  nombre: string;
  categoria: CategoriaProducto;
  /** Precio neto unitario en CLP. null = aún no configurado por la empresa. */
  precioNeto: number | null;
  /** true si el precio es un valor de demostración pendiente de confirmar. */
  esPrecioDemo: boolean;
  activo: boolean;
  /** Si es false, el producto se considera siempre disponible. */
  controlaStock: boolean;
  stockDisponible: number;
  /** Publicado para empresas (cotizador y cotizaciones). Ausente = sí (datos anteriores a la etapa 5.4). */
  ventaEmpresas?: boolean;
  /** Sus unidades cuentan para el pedido mínimo de bidones. Ausente = solo la categoría "bidon". */
  cuentaMinimo?: boolean;
  /** Nombre visible de la categoría (p. ej. "Dispensadores"). */
  categoriaNombre?: string;
  /** Presentación o capacidad (p. ej. "20 L"). */
  presentacion?: string | null;
}

/** ¿Suma para el mínimo de bidones? Por defecto, solo la categoría "bidon". */
export const cuentaParaMinimo = (p: Pick<Producto, "categoria" | "cuentaMinimo">): boolean => p.cuentaMinimo ?? p.categoria === "bidon";

/** ¿Se puede ofrecer a empresas? Habilitado y publicado en el canal empresas. */
export const disponibleEmpresas = (p: Pick<Producto, "activo" | "ventaEmpresas">): boolean => p.activo && p.ventaEmpresas !== false;

export interface TramoDescuento {
  id: string;
  /** Aplica a un producto específico… */
  productoId?: string | null;
  /** …o a todos los productos de una categoría. Si ambos son null, aplica a todo. */
  categoria?: CategoriaProducto | null;
  /** Unidades mínimas sumadas dentro del alcance del tramo. */
  cantidadMinima: number;
  /** Porcentaje 0-100. */
  porcentaje: number;
  /** Si es true, solo aplica a suministro recurrente. */
  soloRecurrente: boolean;
  activo: boolean;
}

export interface Cobertura {
  comuna: string;
  costoDespachoNeto: number;
  activa: boolean;
}

import type { HorarioSemana } from "../chile/horario-semana";

export interface ReglasComerciales {
  tasaIva: number; // 0.19
  vigenciaDias: number; // 15
  anticipacionHoras: number; // 24
  horaInicioEntrega: number; // 8
  horaFinEntrega: number; // 17
  /**
   * Ventana de entrega por día (con minutos). Si existe, manda sobre horaInicio/horaFinEntrega,
   * que quedan como referencia general.
   */
  horarioEntrega?: HorarioSemana | null;
  /** Días ISO con entrega: 1 = lunes … 7 = domingo. */
  diasEntrega: number[];
  /** Feriados u otros días sin reparto, YYYY-MM-DD. */
  fechasSinEntrega: string[];
  pedidoMinimoNeto: number;
  pedidoMinimoUnidades: number;
  /** Sobre estas unidades por línea, el agente deriva a una persona. */
  cantidadMaximaAutonomaPorLinea: number;
  /** Sobre este total neto, el agente deriva a una persona. */
  montoMaximoAutonomoNeto: number;
  mediosPago: string[];
  plazoCreditoDias: number;
  /** Si es false, el motor rechaza productos con precio de demostración. */
  permitirPreciosDemo: boolean;
  zonaHoraria: string;
}

export interface LineaSolicitud {
  productoId: string;
  cantidad: number;
}

export interface SolicitudCotizacion {
  comuna: string;
  lineas: LineaSolicitud[];
  frecuencia: Frecuencia;
  /** Fecha de entrega solicitada YYYY-MM-DD. Si falta, se propone la más próxima. */
  fechaEntrega?: string | null;
  /** Viene de la ficha del cliente en BD, nunca de lo que diga el chat. */
  clienteConCreditoAutorizado: boolean;
}

export interface ContextoCotizacion {
  productos: Producto[];
  tramos: TramoDescuento[];
  coberturas: Cobertura[];
  reglas: ReglasComerciales;
  ahora: Date;
}

export interface LineaCotizada {
  productoId: string;
  sku: string;
  nombre: string;
  cantidad: number;
  precioUnitarioNeto: number;
  subtotalNeto: number;
  descuentoPorcentaje: number;
  descuentoNeto: number;
  totalLineaNeto: number;
  tramoDescuentoId: string | null;
  esPrecioDemo: boolean;
  /** Presentación del producto al momento de cotizar (copia). */
  presentacion?: string | null;
}

export interface Cotizacion {
  lineas: LineaCotizada[];
  subtotalNeto: number;
  descuentoNeto: number;
  despachoNeto: number;
  netoAfecto: number;
  tasaIva: number;
  iva: number;
  total: number;
  comuna: string;
  frecuencia: Frecuencia;
  fechaEntrega: string;
  ventanaEntrega: string;
  fechaEmision: string;
  validaHasta: string;
  condicionPago: string;
  mediosPago: string[];
  usaDatosDemo: boolean;
  /** Copia exacta de reglas usadas, para guardar con la cotización. */
  reglasAplicadas: ReglasComerciales;
}

export type CodigoError =
  | "SIN_LINEAS"
  | "CANTIDAD_INVALIDA"
  | "PRODUCTO_NO_EXISTE"
  | "PRODUCTO_INACTIVO"
  | "PRECIO_NO_CONFIGURADO"
  | "PRECIO_DEMO_NO_PERMITIDO"
  | "SIN_STOCK"
  | "FUERA_COBERTURA"
  | "BAJO_PEDIDO_MINIMO"
  | "FECHA_INVALIDA"
  | "FECHA_NO_DISPONIBLE"
  | "REQUIERE_ATENCION_HUMANA";

export interface ErrorCotizacion {
  codigo: CodigoError;
  mensaje: string;
  detalle?: Record<string, unknown>;
}

export type ResultadoCotizacion =
  | { ok: true; cotizacion: Cotizacion }
  | { ok: false; errores: ErrorCotizacion[] };
