/**
 * PDF del manifiesto de reparto (A4). Documento OPERATIVO INTERNO: lo indica en el
 * encabezado, en cada pie de página y en los metadatos. No es factura ni guía de despacho.
 */
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { clp, fechaConAnio, telefonoChile } from "../formato";
import { ETIQUETA_PAGO, ETIQUETA_MEDIO } from "../domicilio/tipos";
import { AVISO_MANIFIESTO, ETIQUETA_ORDEN, ETIQUETA_PARADA, ETIQUETA_RUTA, type Manifiesto } from "../reparto/manifiesto";
import { A4, ANCHO, CELESTE, GRIS, LINEA, Lienzo, M, MARINO, type PdfGenerado } from "./cotizacion";

const ROJO = rgb(0.7, 0.1, 0.1);

export async function generarPdfManifiesto(m: Manifiesto, empresa: string, generadoEn: Date): Promise<PdfGenerado> {
  const doc = await PDFDocument.create();
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const negrita = await doc.embedFont(StandardFonts.HelveticaBold);
  const L = new Lienzo(doc, regular, negrita);
  doc.setTitle(`Manifiesto ${m.ruta.numero}`);
  doc.setSubject(AVISO_MANIFIESTO);
  doc.setAuthor(empresa);
  doc.setCreator("Ríos de Manantiales");
  doc.setLanguage("es-CL");

  const encabezadoContinuacion = () => {
    L.texto(`Manifiesto ${m.ruta.numero} · ${fechaConAnio(m.ruta.fecha)} (continuación)`, M, L.y, 9, { f: negrita, color: GRIS });
    L.y -= 18;
  };

  L.nuevaPagina();
  L.texto("MANIFIESTO DE REPARTO", M, L.y, 16, { f: negrita });
  L.texto(m.ruta.numero, M + ANCHO, L.y, 14, { f: negrita, derecha: true });
  L.y -= 15;
  L.texto("DOCUMENTO OPERATIVO INTERNO · NO ES FACTURA NI GUÍA DE DESPACHO", M, L.y, 8.5, { f: negrita, color: ROJO });
  L.y -= 18;

  const filas: [string, string][] = [
    ["Empresa", empresa],
    ["Fecha de reparto", fechaConAnio(m.ruta.fecha)],
    ["Vehículo", m.vehiculo ? `${m.vehiculo.nombre}${m.vehiculo.patente ? ` · ${m.vehiculo.patente}` : ""} · capacidad ${m.vehiculo.capacidad} u.` : "—"],
    ["Repartidor", m.repartidor ? `${m.repartidor.nombre}${m.repartidor.telefono ? ` · ${m.repartidor.telefono}` : ""}` : "Sin asignar"],
    ["Estado", ETIQUETA_RUTA[m.ruta.estado]],
    ["Orden de paradas", ETIQUETA_ORDEN[m.ruta.ordenFuente]],
  ];
  if (m.ruta.distanciaM !== null || m.ruta.duracionS !== null) {
    filas.push(["Estimación del servicio de rutas", [m.ruta.distanciaM !== null ? `${(m.ruta.distanciaM / 1000).toFixed(1)} km` : null, m.ruta.duracionS !== null ? `${Math.round(m.ruta.duracionS / 60)} min` : null].filter(Boolean).join(" · ")]);
  }
  for (const [k, v] of filas) {
    L.texto(k, M, L.y, 9, { f: negrita });
    for (const l of L.envolver(v, ANCHO - 130, 9)) {
      L.texto(l, M + 130, L.y, 9);
      L.y -= 12;
    }
  }
  L.y -= 6;

  // Resumen de carga
  L.pagina.drawRectangle({ x: M, y: L.y - 4, width: ANCHO, height: 16, color: CELESTE });
  L.texto("Carga del vehículo", M + 6, L.y, 10, { f: negrita });
  L.texto(`${m.resumen.paradas} paradas · ${m.resumen.cargaTotal} u. de carga · por cobrar ${clp(m.resumen.porCobrar)}`, M + ANCHO - 6, L.y, 9, { derecha: true });
  L.y -= 18;
  for (const c of m.carga) {
    L.asegurar(12, encabezadoContinuacion);
    L.texto(`${c.cantidad} × ${c.nombre} (${c.sku})`, M + 6, L.y, 9);
    if (c.envasesARetirar) L.texto(`retirar ${c.envasesARetirar} envases vacíos`, M + ANCHO - 6, L.y, 9, { derecha: true, color: GRIS });
    L.y -= 12;
  }
  if (m.resumen.sinUbicacion) {
    L.y -= 2;
    L.texto(`${m.resumen.sinUbicacion} parada(s) sin ubicación validada: revisar la dirección antes de salir.`, M + 6, L.y, 9, { f: negrita, color: ROJO });
    L.y -= 12;
  }
  L.y -= 8;

  for (const pa of m.paradas) {
    const p = pa.pedido;
    const alto = 92 + pa.lineas.length * 11;
    L.asegurar(Math.min(alto, 200), encabezadoContinuacion);
    L.pagina.drawLine({ start: { x: M, y: L.y + 10 }, end: { x: M + ANCHO, y: L.y + 10 }, thickness: 0.8, color: LINEA });
    L.texto(`${pa.posicion}. ${p.numero}`, M, L.y, 11, { f: negrita });
    L.texto(ETIQUETA_PARADA[pa.estado], M + ANCHO, L.y, 9, { f: negrita, derecha: true, color: pa.estado === "pendiente" ? MARINO : GRIS });
    L.y -= 14;
    L.parrafo(`${p.direccion}, ${p.comuna}${p.lat === null ? "  [SIN UBICACIÓN VALIDADA]" : ""}`, M + 12, ANCHO - 12, 9.5, { f: negrita });
    if (p.referencias) L.parrafo(`Referencias: ${p.referencias}`, M + 12, ANCHO - 12, 8.5);
    L.parrafo(`Recibe: ${p.destinatario.nombre} · ${telefonoChile(p.destinatario.telefono)}`, M + 12, ANCHO - 12, 8.5);
    if (!p.mismoReceptor) L.parrafo(`Solicitó: ${p.solicitante.nombre} · ${telefonoChile(p.solicitante.telefono)}`, M + 12, ANCHO - 12, 8.5, { color: GRIS });
    for (const l of pa.lineas) {
      L.asegurar(11, encabezadoContinuacion);
      const env = l.retornable ? ` · retirar ${l.envasesARetirar} envases${l.envasesVendidos ? ` · ${l.envasesVendidos} envases nuevos` : ""}` : "";
      L.texto(`${l.cantidad} × ${l.nombre}${env}`, M + 12, L.y, 8.5);
      L.y -= 11;
    }
    const pago = p.montoPendiente > 0 ? `${ETIQUETA_PAGO[p.pagoEstado]} · ${ETIQUETA_MEDIO[p.medioPago]} · por cobrar ${clp(p.montoPendiente)}` : "Pagado";
    L.parrafo(`Pago: ${pago} (total ${clp(p.total)})`, M + 12, ANCHO - 12, 8.5, { f: p.montoPendiente > 0 ? negrita : regular });
    if (p.instrucciones) L.parrafo(`Instrucciones: ${p.instrucciones}`, M + 12, ANCHO - 12, 8.5);
    if (p.observaciones) L.parrafo(`Observaciones: ${p.observaciones}`, M + 12, ANCHO - 12, 8.5);
    if (p.notasInternas) L.parrafo(`Nota interna: ${p.notasInternas}`, M + 12, ANCHO - 12, 8.5);
    if (pa.cierre) {
      const c = pa.cierre;
      const det = c.resultado === "ENTREGADO" ? `recibió ${c.receptor}` : `${c.motivo}${c.nuevaFecha ? ` · nueva fecha ${fechaConAnio(c.nuevaFecha)}` : ""}`;
      L.parrafo(`Resultado: ${ETIQUETA_PARADA[pa.estado]} · ${det}${c.observaciones ? ` · ${c.observaciones}` : ""}`, M + 12, ANCHO - 12, 8.5, { f: negrita });
    } else {
      L.asegurar(24, encabezadoContinuacion);
      L.texto("Recibió: ______________________   Firma: ______________   Observaciones: ____________________", M + 12, L.y - 4, 8.5, { color: GRIS });
      L.y -= 16;
    }
    L.y -= 10;
  }
  if (!m.paradas.length) {
    L.texto("Esta ruta no tiene paradas.", M, L.y, 10, { color: GRIS });
  }

  // Pie en todas las páginas
  const paginas = doc.getPages();
  paginas.forEach((pg, i) => {
    L.pagina = pg;
    L.texto(AVISO_MANIFIESTO, M, M - 8, 7.5, { color: GRIS });
    L.texto(`Generado ${generadoEn.toLocaleString("es-CL", { timeZone: "America/Santiago" })} · página ${i + 1} de ${paginas.length}`, A4[0] - M, M - 20, 7.5, { color: GRIS, derecha: true });
  });

  const bytes = await doc.save();
  return { bytes, textos: L.textos, paginas: paginas.length };
}
