/**
 * Motor determinista de cotizaciones.
 *
 * Reglas de diseño:
 * - Función pura: misma entrada => misma salida. Sin acceso a red ni a la BD.
 * - El agente de IA nunca calcula montos: llama a este motor (vía backend) y
 *   solo explica el resultado.
 * - Todo en CLP enteros. El IVA se calcula una sola vez sobre el neto afecto
 *   total y se redondea al peso, como en un documento tributario.
 */

import { normalizarComuna } from "../chile/comunas";
import { aLocal, diaSemanaDe, esFechaValida, sumarDias } from "../chile/fecha";
import { minutosDe, ventanaDeFecha } from "../chile/horario-semana";
import { cuentaParaMinimo, disponibleEmpresas } from "./types";
import type {
  ContextoCotizacion,
  Cotizacion,
  ErrorCotizacion,
  LineaCotizada,
  ReglasComerciales,
  ResultadoCotizacion,
  SolicitudCotizacion,
  TramoDescuento,
  Producto,
} from "./types";

const err = (codigo: ErrorCotizacion["codigo"], mensaje: string, detalle?: Record<string, unknown>): ErrorCotizacion => ({
  codigo,
  mensaje,
  detalle,
});

const formatoClp = (n: number) => "$" + n.toLocaleString("es-CL");

/** Primera fecha en que se puede entregar, respetando anticipación, horario, días y feriados. */
export function primeraFechaEntrega(reglas: ReglasComerciales, ahora: Date): string {
  const listo = new Date(ahora.getTime() + reglas.anticipacionHoras * 3600_000);
  const local = aLocal(listo, reglas.zonaHoraria);
  // Si a la hora en que se cumple la anticipación ya terminó el reparto de ESE día, pasa al siguiente.
  let fecha = local.hora * 60 + local.minuto >= finRepartoMin(local.fecha, reglas) ? sumarDias(local.fecha, 1) : local.fecha;
  for (let i = 0; i < 60; i++) {
    if (esDiaDeEntrega(fecha, reglas)) return fecha;
    fecha = sumarDias(fecha, 1);
  }
  throw new Error("No hay días de entrega configurados en los próximos 60 días");
}

/** Minuto del día en que termina el reparto de una fecha (horario por día o referencia general). */
function finRepartoMin(fecha: string, reglas: ReglasComerciales): number {
  const v = ventanaDeFecha(reglas.horarioEntrega, fecha);
  return v ? minutosDe(v.fin) : reglas.horaFinEntrega * 60;
}

/** "08:30 a 17:30" para la fecha indicada. */
export function ventanaEntregaDe(fecha: string, reglas: ReglasComerciales): string {
  const v = ventanaDeFecha(reglas.horarioEntrega, fecha);
  if (v) return `${v.inicio} a ${v.fin}`;
  return `${String(reglas.horaInicioEntrega).padStart(2, "0")}:00 a ${String(reglas.horaFinEntrega).padStart(2, "0")}:00`;
}

export function esDiaDeEntrega(fecha: string, reglas: ReglasComerciales): boolean {
  return reglas.diasEntrega.includes(diaSemanaDe(fecha)) && !reglas.fechasSinEntrega.includes(fecha);
}

/** Mejor tramo de descuento aplicable a un producto, según las unidades totales en su alcance. */
function mejorTramo(
  producto: Producto,
  solicitud: SolicitudCotizacion,
  productos: Map<string, Producto>,
  tramos: TramoDescuento[],
): TramoDescuento | null {
  let mejor: TramoDescuento | null = null;
  for (const t of tramos) {
    if (!t.activo) continue;
    if (t.soloRecurrente && solicitud.frecuencia === "puntual") continue;
    if (t.productoId && t.productoId !== producto.id) continue;
    if (!t.productoId && t.categoria && t.categoria !== producto.categoria) continue;

    // Unidades dentro del alcance del tramo (producto, categoría o todo).
    const unidades = solicitud.lineas.reduce((acc, l) => {
      const p = productos.get(l.productoId);
      if (!p) return acc;
      if (t.productoId) return p.id === t.productoId ? acc + l.cantidad : acc;
      if (t.categoria) return p.categoria === t.categoria ? acc + l.cantidad : acc;
      return acc + l.cantidad;
    }, 0);

    if (unidades >= t.cantidadMinima && (!mejor || t.porcentaje > mejor.porcentaje)) mejor = t;
  }
  return mejor;
}

export function cotizar(solicitud: SolicitudCotizacion, ctx: ContextoCotizacion): ResultadoCotizacion {
  const { reglas } = ctx;
  const errores: ErrorCotizacion[] = [];
  const productos = new Map(ctx.productos.map((p) => [p.id, p]));

  // 1. Cobertura
  const comunaNorm = normalizarComuna(solicitud.comuna);
  const cobertura = ctx.coberturas.find((c) => c.activa && normalizarComuna(c.comuna) === comunaNorm);
  if (!cobertura) {
    errores.push(err("FUERA_COBERTURA", `No tenemos despacho configurado para la comuna "${solicitud.comuna}".`, { comuna: solicitud.comuna }));
  }

  // 2. Líneas
  if (solicitud.lineas.length === 0) errores.push(err("SIN_LINEAS", "La solicitud no tiene productos."));

  // Agrupa líneas repetidas del mismo producto.
  const agrupadas = new Map<string, number>();
  for (const l of solicitud.lineas) {
    if (!Number.isInteger(l.cantidad) || l.cantidad <= 0) {
      errores.push(err("CANTIDAD_INVALIDA", "Las cantidades deben ser números enteros mayores que cero.", { productoId: l.productoId, cantidad: l.cantidad }));
      continue;
    }
    agrupadas.set(l.productoId, (agrupadas.get(l.productoId) ?? 0) + l.cantidad);
  }
  const solicitudAgrupada: SolicitudCotizacion = {
    ...solicitud,
    lineas: [...agrupadas].map(([productoId, cantidad]) => ({ productoId, cantidad })),
  };

  const lineas: LineaCotizada[] = [];
  for (const { productoId, cantidad } of solicitudAgrupada.lineas) {
    const p = productos.get(productoId);
    if (!p) { errores.push(err("PRODUCTO_NO_EXISTE", "Producto no encontrado en el catálogo.", { productoId })); continue; }
    if (!disponibleEmpresas(p)) { errores.push(err("PRODUCTO_INACTIVO", `${p.nombre} no está disponible para la venta.`, { productoId })); continue; }
    if (p.precioNeto === null) { errores.push(err("PRECIO_NO_CONFIGURADO", `${p.nombre} aún no tiene precio configurado.`, { productoId })); continue; }
    if (p.esPrecioDemo && !reglas.permitirPreciosDemo) {
      errores.push(err("PRECIO_DEMO_NO_PERMITIDO", `El precio de ${p.nombre} es de demostración y no puede usarse en cotizaciones reales.`, { productoId }));
      continue;
    }
    if (p.controlaStock && p.stockDisponible < cantidad) {
      errores.push(err("SIN_STOCK", `Stock insuficiente de ${p.nombre}: disponibles ${p.stockDisponible}, solicitados ${cantidad}.`, { productoId, disponible: p.stockDisponible, solicitado: cantidad }));
      continue;
    }
    if (cantidad > reglas.cantidadMaximaAutonomaPorLinea) {
      errores.push(err("REQUIERE_ATENCION_HUMANA", `Pedidos sobre ${reglas.cantidadMaximaAutonomaPorLinea} unidades de ${p.nombre} los revisa un ejecutivo.`, { productoId, cantidad }));
      continue;
    }

    const tramo = mejorTramo(p, solicitudAgrupada, productos, ctx.tramos);
    const subtotal = p.precioNeto * cantidad;
    const pct = tramo?.porcentaje ?? 0;
    const descuento = Math.round((subtotal * pct) / 100);
    lineas.push({
      productoId: p.id,
      sku: p.sku,
      nombre: p.nombre,
      cantidad,
      precioUnitarioNeto: p.precioNeto,
      subtotalNeto: subtotal,
      descuentoPorcentaje: pct,
      descuentoNeto: descuento,
      totalLineaNeto: subtotal - descuento,
      tramoDescuentoId: tramo?.id ?? null,
      esPrecioDemo: p.esPrecioDemo,
      ...(p.presentacion ? { presentacion: p.presentacion } : {}),
    });
  }

  // 3. Fecha de entrega
  const primera = primeraFechaEntrega(reglas, ctx.ahora);
  let fechaEntrega = primera;
  if (solicitud.fechaEntrega) {
    if (!esFechaValida(solicitud.fechaEntrega)) {
      errores.push(err("FECHA_INVALIDA", "La fecha de entrega no es válida.", { fecha: solicitud.fechaEntrega }));
    } else if (solicitud.fechaEntrega < primera) {
      errores.push(err("FECHA_NO_DISPONIBLE", `Requerimos ${reglas.anticipacionHoras} horas de anticipación. La primera fecha disponible es ${primera}.`, { solicitada: solicitud.fechaEntrega, primeraDisponible: primera }));
    } else if (!esDiaDeEntrega(solicitud.fechaEntrega, reglas)) {
      errores.push(err("FECHA_NO_DISPONIBLE", "No realizamos entregas ese día.", { solicitada: solicitud.fechaEntrega }));
    } else {
      fechaEntrega = solicitud.fechaEntrega;
    }
  }

  if (errores.length > 0) return { ok: false, errores };

  // 4. Totales
  const subtotalNeto = lineas.reduce((a, l) => a + l.subtotalNeto, 0);
  const descuentoNeto = lineas.reduce((a, l) => a + l.descuentoNeto, 0);
  const netoProductos = subtotalNeto - descuentoNeto;
  // El mínimo se cuenta en bidones de cualquier formato; los dispensadores no suman ni lo exigen solos.
  const bidones = lineas.reduce((a, l) => { const p = productos.get(l.productoId); return a + (p && cuentaParaMinimo(p) ? l.cantidad : 0); }, 0);

  if (netoProductos < reglas.pedidoMinimoNeto) {
    errores.push(err("BAJO_PEDIDO_MINIMO", `El pedido mínimo es ${formatoClp(reglas.pedidoMinimoNeto)} neto.`, { minimo: reglas.pedidoMinimoNeto, actual: netoProductos }));
  }
  if (bidones > 0 && bidones < reglas.pedidoMinimoUnidades) {
    errores.push(err("BAJO_PEDIDO_MINIMO", `El pedido mínimo es de ${reglas.pedidoMinimoUnidades} bidones (de cualquier formato).`, { minimo: reglas.pedidoMinimoUnidades, actual: bidones }));
  }
  if (netoProductos > reglas.montoMaximoAutonomoNeto) {
    errores.push(err("REQUIERE_ATENCION_HUMANA", "Por el monto del pedido, un ejecutivo preparará la cotización.", { neto: netoProductos }));
  }
  if (errores.length > 0) return { ok: false, errores };

  const despachoNeto = cobertura!.costoDespachoNeto;
  const netoAfecto = netoProductos + despachoNeto;
  const iva = Math.round(netoAfecto * reglas.tasaIva);
  const fechaEmision = aLocal(ctx.ahora, reglas.zonaHoraria).fecha;

  const cotizacion: Cotizacion = {
    lineas,
    subtotalNeto,
    descuentoNeto,
    despachoNeto,
    netoAfecto,
    tasaIva: reglas.tasaIva,
    iva,
    total: netoAfecto + iva,
    comuna: cobertura!.comuna,
    frecuencia: solicitud.frecuencia,
    fechaEntrega,
    ventanaEntrega: ventanaEntregaDe(fechaEntrega, reglas),
    fechaEmision,
    validaHasta: sumarDias(fechaEmision, reglas.vigenciaDias),
    condicionPago: solicitud.clienteConCreditoAutorizado
      ? `Factura con pago a ${reglas.plazoCreditoDias} días (crédito autorizado)`
      : `Pago al contado: ${reglas.mediosPago.join(" o ")}`,
    mediosPago: [...reglas.mediosPago],
    usaDatosDemo: lineas.some((l) => l.esPrecioDemo),
    reglasAplicadas: structuredClone(reglas),
  };
  return { ok: true, cotizacion };
}

/** Una cotización vence al terminar el día `validaHasta` (hora de Chile). */
export function cotizacionVencida(validaHasta: string, ahora: Date, zona = "America/Santiago"): boolean {
  return aLocal(ahora, zona).fecha > validaHasta;
}

export interface DiferenciaRevalidacion {
  campo: string;
  antes: unknown;
  ahora: unknown;
}

/**
 * Revalida una cotización al momento de aceptarla: recalcula con el catálogo
 * y reglas vigentes y compara. Si algo cambió, NO se convierte en pedido:
 * se debe emitir una nueva versión.
 */
export function revalidarCotizacion(
  original: Cotizacion,
  solicitud: SolicitudCotizacion,
  ctx: ContextoCotizacion,
):
  | { ok: true }
  | { ok: false; motivo: "VENCIDA" | "YA_NO_COTIZABLE" | "CONDICIONES_CAMBIARON"; errores?: ErrorCotizacion[]; diferencias?: DiferenciaRevalidacion[] } {
  if (cotizacionVencida(original.validaHasta, ctx.ahora, ctx.reglas.zonaHoraria)) return { ok: false, motivo: "VENCIDA" };

  // La fecha de entrega original puede haber quedado en el pasado: se revalida contra hoy.
  const r = cotizar({ ...solicitud, fechaEntrega: original.fechaEntrega }, ctx);
  if (!r.ok) return { ok: false, motivo: "YA_NO_COTIZABLE", errores: r.errores };

  const dif: DiferenciaRevalidacion[] = [];
  const nueva = r.cotizacion;
  for (const campo of ["subtotalNeto", "descuentoNeto", "despachoNeto", "iva", "total"] as const) {
    if (nueva[campo] !== original[campo]) dif.push({ campo, antes: original[campo], ahora: nueva[campo] });
  }
  if (nueva.condicionPago !== original.condicionPago) dif.push({ campo: "condicionPago", antes: original.condicionPago, ahora: nueva.condicionPago });
  return dif.length ? { ok: false, motivo: "CONDICIONES_CAMBIARON", diferencias: dif } : { ok: true };
}
