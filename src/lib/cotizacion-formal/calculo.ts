/**
 * Cálculo de una cotización formal reutilizando el motor determinista.
 *
 * Lo que decide el propietario se traduce a entradas del motor:
 * - Precio unitario acordado  => copia del producto con ese precio (deja de ser "demo").
 * - Descuento por línea       => tramo de descuento solo para ese producto.
 * - Despacho manual           => tarifa de cobertura para esa comuna.
 * - Crédito                   => clienteConCreditoAutorizado.
 * - Vigencia                  => reglas.vigenciaDias.
 * Los límites del agente automático no aplican al propietario.
 * Al EMITIR no se aceptan precios de demostración.
 */
import { cotizar } from "../pricing/engine";
import type { Cobertura, Cotizacion, ErrorCotizacion, Producto, ReglasComerciales, TramoDescuento } from "../pricing/types";
import { normalizarComuna } from "../chile/comunas";
import type { Borrador } from "./esquema";

export interface ContextoCalculo {
  productos: Producto[];
  coberturas: Cobertura[];
  reglas: ReglasComerciales;
  ahora: Date;
}

export type ResultadoCalculo =
  | { ok: true; cotizacion: Cotizacion }
  | { ok: false; errores: ErrorCotizacion[] }
  | { ok: false; incompleto: true; faltantes: string[] };

export function calcularFormal(b: Borrador, ctx: ContextoCalculo, opciones: { paraEmitir: boolean }): ResultadoCalculo {
  const faltantes: string[] = [];
  if (b.lineas.length === 0) faltantes.push("Agrega al menos un producto.");
  if (!b.comuna) faltantes.push("Indica la comuna de despacho.");
  if (faltantes.length) return { ok: false, incompleto: true, faltantes };

  const precios = new Map(b.lineas.filter((l) => l.precioUnitarioNeto !== null).map((l) => [l.productoId, l.precioUnitarioNeto!]));
  const productos: Producto[] = ctx.productos.map((p) =>
    precios.has(p.id) ? { ...p, precioNeto: precios.get(p.id)!, esPrecioDemo: false } : p,
  );

  const tramos: TramoDescuento[] = b.lineas
    .filter((l) => l.descuentoPorcentaje > 0)
    .map((l) => ({
      id: `manual-${l.productoId}`,
      productoId: l.productoId,
      categoria: null,
      cantidadMinima: 1,
      porcentaje: l.descuentoPorcentaje,
      soloRecurrente: false,
      activo: true,
    }));

  const comuna = normalizarComuna(b.comuna!);
  const coberturas: Cobertura[] =
    b.despachoNeto === null
      ? ctx.coberturas
      : ctx.coberturas.map((c) => (normalizarComuna(c.comuna) === comuna ? { ...c, costoDespachoNeto: b.despachoNeto! } : c));

  const reglas: ReglasComerciales = {
    ...ctx.reglas,
    vigenciaDias: b.vigenciaDias,
    cantidadMaximaAutonomaPorLinea: Number.MAX_SAFE_INTEGER,
    montoMaximoAutonomoNeto: Number.MAX_SAFE_INTEGER,
    permitirPreciosDemo: !opciones.paraEmitir,
  };

  const r = cotizar(
    {
      comuna: b.comuna!,
      lineas: b.lineas.map((l) => ({ productoId: l.productoId, cantidad: l.cantidad })),
      frecuencia: b.frecuencia,
      fechaEntrega: b.fechaEntrega,
      clienteConCreditoAutorizado: b.credito,
    },
    { productos, tramos, coberturas, reglas, ahora: ctx.ahora },
  );
  if (!r.ok) return { ok: false, errores: r.errores };

  // Orden de las líneas tal como las ingresó el propietario.
  const orden = new Map(b.lineas.map((l, i) => [l.productoId, i]));
  const lineas = [...r.cotizacion.lineas].sort((x, y) => (orden.get(x.productoId) ?? 0) - (orden.get(y.productoId) ?? 0));
  const condicionPago = b.condicionPago ?? r.cotizacion.condicionPago;
  return { ok: true, cotizacion: { ...r.cotizacion, lineas, condicionPago } };
}

export function totalesDe(c: Cotizacion) {
  return {
    subtotalNeto: c.subtotalNeto,
    descuentoNeto: c.descuentoNeto,
    despachoNeto: c.despachoNeto,
    netoAfecto: c.netoAfecto,
    tasaIva: c.tasaIva,
    iva: c.iva,
    total: c.total,
  };
}
