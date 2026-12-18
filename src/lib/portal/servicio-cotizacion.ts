import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { calcularFormal, totalesDe, type ResultadoCalculo } from "../cotizacion-formal/calculo";
import { esquemaBorrador, limpiarBorrador, erroresZod, type Borrador } from "../cotizacion-formal/esquema";
import { datosFaltantes, type DatosFaltantes } from "../cotizacion-formal/faltantes";
import { construirSnapshot } from "../cotizacion-formal/snapshot";
import type { SnapshotCotizacion } from "../cotizacion-formal/tipos";
import { generarPdfCotizacion } from "../pdf/cotizacion";
import { clp } from "../formato";
import { LOGO_PDF_JPG_BASE64 } from "../pdf/logo";
import {
  ErrorDatos,
  cargarCatalogo,
  cargarEmisor,
  guardarBorrador,
  obtenerCotizacion,
  obtenerDestinatario,
  rpc,
  type FilaCotizacion,
} from "./repo";

const LOGO = Buffer.from(LOGO_PDF_JPG_BASE64, "base64");

export function validarBorrador(entrada: unknown): { ok: true; borrador: Borrador } | { ok: false; errores: { campo: string; mensaje: string }[] } {
  const r = esquemaBorrador.safeParse(entrada);
  return r.success ? { ok: true, borrador: limpiarBorrador(r.data) } : { ok: false, errores: erroresZod(r.error) };
}

/** Guarda el borrador y recalcula montos en el servidor. Nunca acepta montos del navegador. */
export async function guardar(sb: SupabaseClient, id: string, borrador: Borrador, ahora = new Date()) {
  const cot = await obtenerCotizacion(sb, id);
  if (cot.estado !== "borrador") throw new ErrorDatos(409, "Solo se puede editar un borrador. Para corregir una cotización emitida, crea una revisión.");
  const { calculo } = await calcular(sb, borrador, false, ahora);
  await guardarBorrador(sb, id, borrador, calculo.ok && "cotizacion" in calculo ? totalesDe(calculo.cotizacion) : null);
  return { calculo };
}

export async function calcular(sb: SupabaseClient, b: Borrador, paraEmitir: boolean, ahora = new Date()): Promise<{ calculo: ResultadoCalculo }> {
  const cat = await cargarCatalogo(sb, false);
  return { calculo: calcularFormal(b, { productos: cat.productos, coberturas: cat.coberturas, reglas: cat.reglas, ahora }, { paraEmitir }) };
}

export async function estadoBorrador(sb: SupabaseClient, cot: FilaCotizacion, ahora = new Date()): Promise<{ calculo: ResultadoCalculo; faltantes: DatosFaltantes }> {
  const [dest, emisor, { calculo }] = await Promise.all([
    obtenerDestinatario(sb, cot.empresa_id),
    cargarEmisor(sb),
    calcular(sb, cot.borrador, false, ahora),
  ]);
  return { calculo, faltantes: datosFaltantes(dest, cot.borrador, emisor) };
}

/** Emite: recalcula sin precios de demostración, arma la copia inmutable y la guarda con folio. */
export async function emitir(sb: SupabaseClient, id: string, ahora = new Date(), totalVisto?: number): Promise<FilaCotizacion> {
  const cot = await obtenerCotizacion(sb, id);
  if (cot.estado !== "borrador") throw new ErrorDatos(409, "Esta cotización ya fue emitida.");
  const [dest, emisor, { calculo }] = await Promise.all([
    obtenerDestinatario(sb, cot.empresa_id),
    cargarEmisor(sb),
    calcular(sb, cot.borrador, true, ahora),
  ]);
  const faltan = datosFaltantes(dest, cot.borrador, emisor).paraEmitir;
  if (faltan.length) throw new ErrorDatos(422, `Faltan datos para emitir: ${faltan.join(", ")}.`);
  if (!calculo.ok) {
    const msg = "errores" in calculo ? calculo.errores.map((e) => e.mensaje).join(" ") : calculo.faltantes.join(" ");
    throw new ErrorDatos(422, msg);
  }
  // Si un precio o la disponibilidad cambió desde que Mauricio vio la cotización, se pide revisar antes de emitir.
  if (totalVisto !== undefined && totalVisto !== calculo.cotizacion.total) {
    throw new ErrorDatos(409, `Los precios del catálogo cambiaron: el total ahora es ${clp(calculo.cotizacion.total)} (antes ${clp(totalVisto)}). Revisa la cotización y vuelve a emitir.`);
  }
  const snapshot = construirSnapshot({ emisor, destinatario: dest, borrador: cot.borrador, calculo: calculo.cotizacion });
  const fila = await rpc<FilaCotizacion>(sb, "emitir_cotizacion", {
    p_id: id,
    p_snapshot: snapshot,
    p_totales: totalesDe(calculo.cotizacion),
    p_fecha_emision: calculo.cotizacion.fechaEmision,
    p_valida_hasta: calculo.cotizacion.validaHasta,
  });
  if (cot.solicitud_id) {
    await sb.from("solicitudes_cotizacion").update({ estado: "atendida", cotizacion_id: id }).eq("id", cot.solicitud_id);
  }
  return fila;
}

export function nombreArchivo(cot: Pick<FilaCotizacion, "folio" | "revision" | "estado">): string {
  if (cot.estado === "borrador" || !cot.folio) return "Cotizacion-borrador.pdf";
  return `Cotizacion-${cot.folio}${cot.revision > 1 ? `-rev${cot.revision}` : ""}.pdf`;
}

/**
 * PDF de una cotización. Emitida: SIEMPRE desde la copia guardada (no cambia aunque
 * cambien catálogo o cliente). Borrador: vista previa calculada en el momento, marcada como borrador.
 */
export async function pdfDeCotizacion(sb: SupabaseClient, cot: FilaCotizacion, ahora = new Date()) {
  if (cot.estado !== "borrador") {
    if (!cot.snapshot) throw new ErrorDatos(500, "La cotización emitida no tiene su copia guardada.");
    return generarPdfCotizacion(cot.snapshot as SnapshotCotizacion, { folio: cot.folio, revision: cot.revision, borrador: false, logo: LOGO });
  }
  const [dest, emisor, { calculo }] = await Promise.all([
    obtenerDestinatario(sb, cot.empresa_id),
    cargarEmisor(sb),
    calcular(sb, cot.borrador, false, ahora),
  ]);
  if (!calculo.ok) {
    const msg = "errores" in calculo ? calculo.errores.map((e) => e.mensaje).join(" ") : calculo.faltantes.join(" ");
    throw new ErrorDatos(422, `No se puede generar la vista previa: ${msg}`);
  }
  const snapshot = construirSnapshot({ emisor, destinatario: dest, borrador: cot.borrador, calculo: calculo.cotizacion });
  return generarPdfCotizacion(snapshot, { folio: null, revision: cot.revision, borrador: true, logo: LOGO });
}
