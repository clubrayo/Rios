/**
 * Cálculo de un pedido a domicilio en TypeScript.
 *
 * La fuente de verdad con base de datos es la función SQL `cotizar_pedido_domicilio`
 * (los totales de un pedido guardado los calcula SIEMPRE la base). Este módulo replica
 * esas reglas para el modo DEMO (sin base) y para las pruebas de paridad; los mensajes
 * son los mismos que devuelve la función SQL.
 *
 * Los precios a domicilio son FINALES (IVA incluido). El IVA se informa como desglose:
 * neto = total / (1 + tasa), redondeado al peso.
 */
import { normalizarComuna } from "../chile/comunas";
import type { CoberturaDomicilio, ConfigDomicilio, LineaCalculada, LineaEntrada, ProductoDomicilio, ResultadoCalculo } from "./tipos";

export interface ContextoCalculo {
  productos: ProductoDomicilio[];
  coberturas: CoberturaDomicilio[];
  config: ConfigDomicilio;
  tasaIva: number;
}

const esEntero = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && Math.floor(n) === n;

export function calcularPedido(lineasEntrada: unknown, comuna: string | null | undefined, ctx: ContextoCalculo): ResultadoCalculo {
  const errores: string[] = [];
  if (!ctx.config.habilitado) errores.push("Los pedidos a domicilio no están habilitados.");
  if (!Array.isArray(lineasEntrada) || lineasEntrada.length === 0) return { ok: false, errores: ["Agrega al menos un producto."] };
  if (lineasEntrada.length > 20) return { ok: false, errores: ["Demasiados productos en un pedido."] };

  const vistos = new Set<string>();
  const lineas: LineaCalculada[] = [];
  let subtotal = 0;
  let envases = 0;
  let unidades = 0;
  let bidones = 0;
  let carga = 0;

  for (const bruto of lineasEntrada as unknown[]) {
    const l = bruto as Partial<LineaEntrada> | null;
    if (!l || typeof l !== "object" || typeof l.cantidad !== "number" || typeof l.productoId !== "string") {
      errores.push("Producto o cantidad no válidos.");
      continue;
    }
    if (!esEntero(l.cantidad) || l.cantidad < 1 || l.cantidad > 1000) {
      errores.push("Las cantidades deben ser números enteros entre 1 y 1000.");
      continue;
    }
    if (vistos.has(l.productoId)) {
      errores.push("Cada producto puede aparecer una sola vez.");
      continue;
    }
    vistos.add(l.productoId);
    const p = ctx.productos.find((x) => x.sku.toLowerCase() === l.productoId!.toLowerCase() && x.activo && x.ventaDomicilio);
    if (!p) {
      errores.push(`Producto no disponible: ${l.productoId}.`);
      continue;
    }
    if (p.precioFinal === null) {
      errores.push(`${p.nombre} aún no tiene precio a domicilio.`);
      continue;
    }
    let entregados = 0;
    let comprados = 0;
    if (p.retornable) {
      if (l.envasesEntregados !== undefined && l.envasesEntregados !== null && typeof l.envasesEntregados !== "number") {
        errores.push(`Envases a entregar no válidos para ${p.nombre}.`);
        continue;
      }
      // Sin indicación: recambio completo (un envase vacío por bidón).
      entregados = typeof l.envasesEntregados === "number" ? Math.floor(l.envasesEntregados) : l.cantidad;
      if (entregados < 0 || entregados > l.cantidad) {
        errores.push(`Envases a entregar no válidos para ${p.nombre}.`);
        continue;
      }
      comprados = l.cantidad - entregados;
      if (comprados > 0 && p.precioEnvaseFinal === null) {
        errores.push(`Para ${p.nombre} debes entregar un envase vacío por cada bidón.`);
        continue;
      }
    }
    const total = l.cantidad * p.precioFinal;
    const totalEnv = comprados * (p.precioEnvaseFinal ?? 0);
    subtotal += total;
    envases += totalEnv;
    unidades += l.cantidad;
    if (p.cuentaMinimo ?? p.categoria === "bidon") bidones += l.cantidad;
    carga += l.cantidad * p.unidadesCarga;
    lineas.push({
      productoId: p.sku.toLowerCase(),
      sku: p.sku,
      nombre: p.nombre,
      cantidad: l.cantidad,
      precioUnitario: p.precioFinal,
      total,
      retornable: p.retornable,
      envasesEntregados: entregados,
      envasesComprados: comprados,
      precioEnvase: p.retornable ? p.precioEnvaseFinal : null,
      totalEnvases: totalEnv,
      unidadesCarga: p.unidadesCarga,
    });
  }

  const cob = ctx.coberturas.find((c) => c.activa && normalizarComuna(c.comuna) === normalizarComuna(comuna ?? ""));
  if (!cob) errores.push(`No tenemos despacho configurado para la comuna "${comuna ?? ""}".`);
  if (unidades > ctx.config.maxUnidadesPorPedido) errores.push(`Para más de ${ctx.config.maxUnidadesPorPedido} unidades, contáctanos directamente.`);
  if (bidones > 0 && bidones < ctx.config.unidadesMinimas) {
    errores.push(`El pedido mínimo a domicilio es de ${ctx.config.unidadesMinimas} bidones (de cualquier formato).`);
  }

  if (errores.length > 0 || !cob) return { ok: false, errores };
  const despachoNeto = cob.costoDespachoNeto;
  const despacho = despachoNeto + ivaExacto(despachoNeto, ctx.tasaIva);
  const totalFinal = subtotal + envases + despacho;
  const subtotalNeto = netoDe(subtotal, ctx.tasaIva);
  const envasesNeto = netoDe(envases, ctx.tasaIva);
  const neto = subtotalNeto + envasesNeto + despachoNeto;
  if (subtotalNeto < ctx.config.montoMinimoNeto) return { ok: false, errores: ["El pedido no alcanza el monto mínimo."] };
  return {
    ok: true, preciosConIva: true, lineas,
    subtotal, envases, despacho, total: totalFinal,
    subtotalNeto, envasesNeto, despachoNeto, neto, tasaIva: ctx.tasaIva, iva: totalFinal - neto,
    unidades, carga,
  };
}

/** IVA redondeado al peso con aritmética entera (igual que `round(neto * tasa)` en numeric de Postgres). */
export function ivaExacto(neto: number, tasa: number): number {
  const t = Math.round(tasa * 10_000); // 0.19 -> 1900
  return Math.floor((neto * t + 5_000) / 10_000);
}

/** Neto contenido en un precio final: round(final / (1 + tasa)), con aritmética entera. */
export function netoDe(final: number, tasa: number): number {
  const t = 10_000 + Math.round(tasa * 10_000); // 1.19 -> 11900
  return Math.floor((final * 10_000 * 2 + t) / (2 * t));
}
