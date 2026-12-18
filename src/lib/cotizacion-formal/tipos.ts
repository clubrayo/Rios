import type { Frecuencia } from "../pricing/types";

export type CanalOrigen = "whatsapp" | "correo" | "telefono" | "web";
export type EstadoCotizacion = "borrador" | "emitida" | "enviada" | "aceptada" | "rechazada" | "vencida" | "reemplazada";

/** Fila de `empresas`: un destinatario del directorio (cliente enrolado o contacto no enrolado). */
export interface Destinatario {
  id: string;
  tipo: "empresa" | "persona";
  rut: string | null;
  razon_social: string | null;
  nombre_fantasia: string | null;
  nombre_contacto: string | null;
  giro: string | null;
  correo: string | null;
  telefono: string | null;
  direccion: string | null;
  comuna: string | null;
  canal_origen: CanalOrigen;
  credito_autorizado: boolean;
}

/** Datos del emisor: tabla `configuracion` + `configuracion_cotizacion`. */
export interface Emisor {
  razonSocial: string;
  nombreFantasia: string;
  rut: string;
  giro: string;
  direccion: string;
  telefono: string;
  correos: string[];
  sitioWeb: string | null;
  condicionesGenerales: string | null;
  datosBancarios: DatosBancarios | null;
}

export interface DatosBancarios {
  banco: string | null;
  tipoCuenta: string | null;
  numeroCuenta: string | null;
  titular: string | null;
  rutTitular: string | null;
  correoPagos: string | null;
}

/** Copia inmutable guardada al emitir. Es la única fuente del PDF de una cotización emitida. */
export interface SnapshotCotizacion {
  version: 1;
  folio?: string;
  revision?: number;
  emisor: Emisor;
  destinatario: {
    tipo: "empresa" | "persona";
    rut: string | null;
    razonSocial: string | null;
    nombreContacto: string | null;
    giro: string | null;
    correo: string | null;
    telefono: string | null;
    direccion: string | null;
    comuna: string | null;
  };
  lineas: {
    sku: string;
    nombre: string;
    cantidad: number;
    precioUnitarioNeto: number;
    descuentoPorcentaje: number;
    descuentoNeto: number;
    totalLineaNeto: number;
    /** Presentación al emitir (desde la etapa 5.4; las cotizaciones anteriores no la tienen). */
    presentacion?: string | null;
  }[];
  totales: {
    subtotalNeto: number;
    descuentoNeto: number;
    despachoNeto: number;
    netoAfecto: number;
    tasaIva: number;
    iva: number;
    total: number;
  };
  entrega: {
    comuna: string;
    direccion: string | null;
    fechaEntrega: string;
    fechaIndicada: boolean;
    ventana: string;
    frecuencia: Frecuencia;
  };
  condiciones: {
    fechaEmision: string;
    validaHasta: string;
    vigenciaDias: number;
    condicionPago: string;
    mediosPago: string[];
    observaciones: string | null;
  };
  reglasAplicadas: Record<string, unknown>;
}
