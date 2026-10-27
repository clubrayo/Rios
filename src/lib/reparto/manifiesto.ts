/**
 * Manifiesto electrónico de reparto: modelo y armado a partir de las filas de la base.
 * Es un DOCUMENTO OPERATIVO INTERNO: no es factura ni guía de despacho tributaria.
 */
import type { EstadoPedido, GeoEstado, MedioPago, PagoEstado } from "../domicilio/tipos";

export const AVISO_MANIFIESTO = "Documento operativo interno de reparto. No es una factura ni una guía de despacho tributaria.";

export type EstadoRuta = "planificada" | "en_reparto" | "cerrada" | "anulada";
export type EstadoParada = "pendiente" | "entregado" | "no_entregado" | "cambio_fecha" | "retirada";
export type ResultadoCierre = "ENTREGADO" | "NO_ENTREGADO" | "CAMBIO_DE_FECHA";

export interface FilaRuta {
  id: string;
  numero: string;
  fecha: string;
  estado: EstadoRuta;
  orden_fuente: "aproximado" | "proveedor" | "manual";
  orden_detalle: string | null;
  distancia_m: number | null;
  duracion_s: number | null;
  iniciada_en: string | null;
  cerrada_en: string | null;
  vehiculo_id: string;
  repartidor_id: string | null;
}

export interface FilaParada {
  id: string;
  ruta_id: string;
  pedido_id: string;
  orden: number;
  estado: EstadoParada;
  carga: number | string;
  cerrada_en: string | null;
}

export interface FilaPedido {
  id: string;
  numero: string;
  solicitante_nombre: string;
  solicitante_telefono: string;
  mismo_receptor: boolean;
  destinatario_nombre: string;
  destinatario_telefono: string;
  direccion: string;
  comuna: string;
  referencias: string | null;
  instrucciones: string | null;
  observaciones: string | null;
  notas_internas: string | null;
  lat: number | string | null;
  lng: number | string | null;
  geo_estado: GeoEstado;
  estado: EstadoPedido;
  confirmacion: "pendiente" | "confirmado";
  medio_pago: MedioPago;
  pago_estado: PagoEstado;
  total: number;
  monto_pagado: number;
}

export interface FilaLinea {
  pedido_id: string;
  sku: string;
  nombre: string;
  cantidad: number;
  retornable: boolean;
  envases_entregados: number;
  envases_comprados: number;
}

export interface FilaIntento {
  id: string;
  parada_id: string;
  resultado: ResultadoCierre;
  receptor: string | null;
  motivo: string | null;
  observaciones: string | null;
  nueva_fecha: string | null;
  registrado_en: string;
  pago_declarado: number | null;
}

export interface ParadaManifiesto {
  id: string;
  orden: number;
  posicion: number;
  estado: EstadoParada;
  carga: number;
  pedido: {
    id: string;
    numero: string;
    solicitante: { nombre: string; telefono: string };
    destinatario: { nombre: string; telefono: string };
    mismoReceptor: boolean;
    direccion: string;
    comuna: string;
    referencias: string | null;
    instrucciones: string | null;
    observaciones: string | null;
    notasInternas: string | null;
    lat: number | null;
    lng: number | null;
    geoEstado: GeoEstado;
    medioPago: MedioPago;
    pagoEstado: PagoEstado;
    total: number;
    montoPagado: number;
    /** Lo que falta cobrar (0 si está pagado). */
    montoPendiente: number;
  };
  lineas: { sku: string; nombre: string; cantidad: number; retornable: boolean; envasesARetirar: number; envasesVendidos: number }[];
  cierre: { id: string; resultado: ResultadoCierre; receptor: string | null; motivo: string | null; observaciones: string | null; nuevaFecha: string | null; registradoEn: string; pagoDeclarado: number | null } | null;
}

export interface Manifiesto {
  ruta: {
    id: string;
    numero: string;
    fecha: string;
    estado: EstadoRuta;
    ordenFuente: FilaRuta["orden_fuente"];
    ordenDetalle: string | null;
    distanciaM: number | null;
    duracionS: number | null;
    iniciadaEn: string | null;
    cerradaEn: string | null;
  };
  vehiculo: { id: string; nombre: string; patente: string | null; capacidad: number } | null;
  repartidor: { id: string; nombre: string; telefono: string | null } | null;
  paradas: ParadaManifiesto[];
  carga: { sku: string; nombre: string; cantidad: number; envasesARetirar: number }[];
  resumen: { paradas: number; pendientes: number; entregadas: number; noEntregadas: number; cargaTotal: number; porCobrar: number; sinUbicacion: number };
}

const n = (x: number | string | null | undefined) => (x === null || x === undefined ? null : Number(x));

export function montoPendiente(p: { pago_estado: PagoEstado; total: number; monto_pagado: number }): number {
  return p.pago_estado === "pagado" ? 0 : Math.max(Number(p.total) - Number(p.monto_pagado), 0);
}

export function armarManifiesto(d: {
  ruta: FilaRuta;
  vehiculo: { id: string; nombre: string; patente: string | null; capacidad_unidades: number | string } | null;
  repartidor: { id: string; nombre: string; telefono: string | null } | null;
  paradas: FilaParada[];
  pedidos: FilaPedido[];
  lineas: FilaLinea[];
  intentos: FilaIntento[];
}): Manifiesto {
  const pedidos = new Map(d.pedidos.map((p) => [p.id, p]));
  // Las paradas retiradas (pedido movido, anulado o reprogramado antes de salir) no forman parte del manifiesto.
  const visibles = d.paradas.filter((p) => p.estado !== "retirada" && pedidos.has(p.pedido_id)).sort((a, b) => a.orden - b.orden);
  const paradas: ParadaManifiesto[] = visibles.map((pa, i) => {
    const p = pedidos.get(pa.pedido_id)!;
    const it = d.intentos.find((x) => x.parada_id === pa.id) ?? null;
    return {
      id: pa.id,
      orden: pa.orden,
      posicion: i + 1,
      estado: pa.estado,
      carga: Number(pa.carga),
      pedido: {
        id: p.id,
        numero: p.numero,
        solicitante: { nombre: p.solicitante_nombre, telefono: p.solicitante_telefono },
        destinatario: { nombre: p.destinatario_nombre, telefono: p.destinatario_telefono },
        mismoReceptor: p.mismo_receptor,
        direccion: p.direccion,
        comuna: p.comuna,
        referencias: p.referencias,
        instrucciones: p.instrucciones,
        observaciones: p.observaciones,
        notasInternas: p.notas_internas,
        lat: n(p.lat),
        lng: n(p.lng),
        geoEstado: p.geo_estado,
        medioPago: p.medio_pago,
        pagoEstado: p.pago_estado,
        total: Number(p.total),
        montoPagado: Number(p.monto_pagado),
        montoPendiente: montoPendiente(p),
      },
      lineas: d.lineas
        .filter((l) => l.pedido_id === p.id)
        .map((l) => ({ sku: l.sku, nombre: l.nombre, cantidad: l.cantidad, retornable: l.retornable, envasesARetirar: l.envases_entregados, envasesVendidos: l.envases_comprados })),
      cierre: it && {
        id: it.id, resultado: it.resultado, receptor: it.receptor, motivo: it.motivo, observaciones: it.observaciones,
        nuevaFecha: it.nueva_fecha, registradoEn: it.registrado_en, pagoDeclarado: it.pago_declarado,
      },
    };
  });

  // Resumen de carga: todo lo que sale en el vehículo (paradas pendientes y ya cerradas en esta ruta).
  const carga = new Map<string, { sku: string; nombre: string; cantidad: number; envasesARetirar: number }>();
  for (const pa of paradas) {
    for (const l of pa.lineas) {
      const c = carga.get(l.sku) ?? { sku: l.sku, nombre: l.nombre, cantidad: 0, envasesARetirar: 0 };
      c.cantidad += l.cantidad;
      c.envasesARetirar += l.envasesARetirar;
      carga.set(l.sku, c);
    }
  }

  return {
    ruta: {
      id: d.ruta.id, numero: d.ruta.numero, fecha: d.ruta.fecha, estado: d.ruta.estado, ordenFuente: d.ruta.orden_fuente,
      ordenDetalle: d.ruta.orden_detalle, distanciaM: d.ruta.distancia_m, duracionS: d.ruta.duracion_s,
      iniciadaEn: d.ruta.iniciada_en, cerradaEn: d.ruta.cerrada_en,
    },
    vehiculo: d.vehiculo && { id: d.vehiculo.id, nombre: d.vehiculo.nombre, patente: d.vehiculo.patente, capacidad: Number(d.vehiculo.capacidad_unidades) },
    repartidor: d.repartidor,
    paradas,
    carga: [...carga.values()].sort((a, b) => a.sku.localeCompare(b.sku)),
    resumen: {
      paradas: paradas.length,
      pendientes: paradas.filter((p) => p.estado === "pendiente").length,
      entregadas: paradas.filter((p) => p.estado === "entregado").length,
      noEntregadas: paradas.filter((p) => p.estado === "no_entregado" || p.estado === "cambio_fecha").length,
      cargaTotal: paradas.reduce((a, p) => a + p.carga, 0),
      porCobrar: paradas.filter((p) => p.estado === "pendiente").reduce((a, p) => a + p.pedido.montoPendiente, 0),
      sinUbicacion: paradas.filter((p) => p.pedido.lat === null).length,
    },
  };
}

export const ETIQUETA_ORDEN: Record<FilaRuta["orden_fuente"], string> = {
  aproximado: "Orden aproximado (cercanía en línea recta; no considera calles ni tráfico)",
  proveedor: "Orden calculado por el servicio de rutas",
  manual: "Orden definido manualmente",
};

export const ETIQUETA_PARADA: Record<EstadoParada, string> = {
  pendiente: "Pendiente",
  entregado: "Entregado",
  no_entregado: "No entregado",
  cambio_fecha: "Cambio de fecha",
  retirada: "Retirada",
};

export const ETIQUETA_RUTA: Record<EstadoRuta, string> = {
  planificada: "Planificada",
  en_reparto: "En reparto",
  cerrada: "Cerrada",
  anulada: "Anulada",
};
