import type { Cotizacion } from "../pricing/types";
import type { Borrador } from "./esquema";
import type { Destinatario, Emisor, SnapshotCotizacion } from "./tipos";
import { totalesDe } from "./calculo";

/**
 * Copia completa de todo lo que aparece en el documento. Se guarda al emitir;
 * cambios posteriores en catálogo, cliente o empresa no alteran lo emitido.
 * También se usa (sin guardar) para la vista previa de un borrador.
 */
export function construirSnapshot(p: { emisor: Emisor; destinatario: Destinatario; borrador: Borrador; calculo: Cotizacion }): SnapshotCotizacion {
  const { emisor, destinatario: d, borrador: b, calculo: c } = p;
  const { reglasAplicadas, ...resto } = c;
  void resto;
  return {
    version: 1,
    emisor: structuredClone(emisor),
    destinatario: {
      tipo: d.tipo,
      rut: d.rut,
      razonSocial: d.razon_social,
      nombreContacto: d.nombre_contacto,
      giro: d.giro,
      correo: d.correo,
      telefono: d.telefono,
      direccion: d.direccion,
      comuna: d.comuna,
    },
    lineas: c.lineas.map((l) => ({
      sku: l.sku,
      nombre: l.nombre,
      cantidad: l.cantidad,
      precioUnitarioNeto: l.precioUnitarioNeto,
      descuentoPorcentaje: l.descuentoPorcentaje,
      descuentoNeto: l.descuentoNeto,
      totalLineaNeto: l.totalLineaNeto,
      ...(l.presentacion ? { presentacion: l.presentacion } : {}),
    })),
    totales: totalesDe(c),
    entrega: {
      comuna: c.comuna,
      direccion: b.direccion ?? d.direccion,
      fechaEntrega: c.fechaEntrega,
      fechaIndicada: b.fechaEntrega !== null,
      ventana: c.ventanaEntrega,
      frecuencia: c.frecuencia,
    },
    condiciones: {
      fechaEmision: c.fechaEmision,
      validaHasta: c.validaHasta,
      vigenciaDias: b.vigenciaDias,
      condicionPago: c.condicionPago,
      mediosPago: c.mediosPago,
      observaciones: b.observaciones,
    },
    reglasAplicadas: structuredClone(reglasAplicadas) as unknown as Record<string, unknown>,
  };
}
