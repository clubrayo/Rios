/**
 * PDF de cotización (A4) con pdf-lib. Se genera siempre en el servidor a partir
 * de la copia inmutable (snapshot) de una cotización emitida, o de una vista
 * previa de borrador marcada como tal. No se presenta como factura.
 */
import { PDFDocument, StandardFonts, degrees, rgb, type PDFFont, type PDFImage, type PDFPage, type RGB } from "pdf-lib";
import { formatearRut } from "../chile/rut";
import { clp, fechaConAnio, fechaLarga, telefonoChile } from "../formato";
import type { SnapshotCotizacion } from "../cotizacion-formal/tipos";

export interface OpcionesPdf {
  folio: string | null; // null en borradores
  revision: number;
  borrador: boolean;
  /** Logo en JPEG o PNG. */
  logo?: Uint8Array | null;
}

export interface PdfGenerado {
  bytes: Uint8Array;
  /** Textos dibujados, en orden. Se usan en pruebas y para verificar el contenido. */
  textos: string[];
  paginas: number;
}

export const MARINO = rgb(14 / 255, 42 / 255, 92 / 255);
export const AGUA = rgb(29 / 255, 111 / 255, 191 / 255);
export const GRIS = rgb(0.38, 0.42, 0.5);
export const LINEA = rgb(0.79, 0.88, 0.95);
export const CELESTE = rgb(0.91, 0.95, 0.98);
export const BLANCO = rgb(1, 1, 1);

export const A4: [number, number] = [595.28, 841.89];
export const M = 44; // margen
export const ANCHO = A4[0] - 2 * M;

const FRECUENCIA: Record<string, string> = {
  puntual: "Compra puntual",
  semanal: "Suministro semanal",
  quincenal: "Suministro quincenal",
  mensual: "Suministro mensual",
};

export const AVISO_NO_FACTURA = "Este documento es una cotización. No es una factura ni un documento tributario electrónico.";

export class Lienzo {
  doc: PDFDocument;
  regular: PDFFont;
  negrita: PDFFont;
  pagina!: PDFPage;
  y = 0;
  textos: string[] = [];
  private cache = new Map<string, boolean>();

  constructor(doc: PDFDocument, regular: PDFFont, negrita: PDFFont) {
    this.doc = doc;
    this.regular = regular;
    this.negrita = negrita;
  }

  /** Reemplaza caracteres que la fuente estándar (WinAnsi) no puede dibujar. */
  seguro(t: string): string {
    let s = "";
    for (const ch of t.replace(/\s+/g, " ")) {
      let ok = this.cache.get(ch);
      if (ok === undefined) {
        try {
          this.regular.widthOfTextAtSize(ch, 10);
          ok = true;
        } catch {
          ok = false;
        }
        this.cache.set(ch, ok);
      }
      s += ok ? ch : "?";
    }
    return s;
  }

  ancho(t: string, tam: number, f = this.regular) {
    return f.widthOfTextAtSize(this.seguro(t), tam);
  }

  texto(t: string, x: number, y: number, tam: number, o: { f?: PDFFont; color?: RGB; derecha?: boolean } = {}) {
    const s = this.seguro(t);
    const f = o.f ?? this.regular;
    const xx = o.derecha ? x - f.widthOfTextAtSize(s, tam) : x;
    this.pagina.drawText(s, { x: xx, y, size: tam, font: f, color: o.color ?? MARINO });
    this.textos.push(s);
  }

  envolver(t: string, ancho: number, tam: number, f = this.regular): string[] {
    const palabras = this.seguro(t).split(" ");
    const lineas: string[] = [];
    let actual = "";
    for (const p of palabras) {
      const prueba = actual ? `${actual} ${p}` : p;
      if (f.widthOfTextAtSize(prueba, tam) <= ancho) actual = prueba;
      else {
        if (actual) lineas.push(actual);
        // Palabra más larga que el ancho: se corta.
        let resto = p;
        while (f.widthOfTextAtSize(resto, tam) > ancho && resto.length > 1) {
          let i = resto.length - 1;
          while (i > 1 && f.widthOfTextAtSize(resto.slice(0, i), tam) > ancho) i--;
          lineas.push(resto.slice(0, i));
          resto = resto.slice(i);
        }
        actual = resto;
      }
    }
    if (actual) lineas.push(actual);
    return lineas.length ? lineas : [""];
  }

  parrafo(t: string, x: number, ancho: number, tam: number, o: { f?: PDFFont; color?: RGB; interlinea?: number } = {}) {
    const il = o.interlinea ?? tam * 1.35;
    for (const l of this.envolver(t, ancho, tam, o.f)) {
      this.asegurar(il);
      this.texto(l, x, this.y, tam, o);
      this.y -= il;
    }
  }

  nuevaPagina = () => {
    this.pagina = this.doc.addPage(A4);
    this.y = A4[1] - M;
  };

  /** Si no cabe `alto`, continúa en una página nueva. */
  asegurar(alto: number, alCambiar?: () => void) {
    if (this.y - alto < M + 40) {
      this.nuevaPagina();
      alCambiar?.();
    }
  }
}

export async function generarPdfCotizacion(s: SnapshotCotizacion, op: OpcionesPdf): Promise<PdfGenerado> {
  const doc = await PDFDocument.create();
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const negrita = await doc.embedFont(StandardFonts.HelveticaBold);
  const L = new Lienzo(doc, regular, negrita);
  let logo: PDFImage | null = null;
  if (op.logo?.length) {
    try {
      logo = op.logo[0] === 0xff && op.logo[1] === 0xd8 ? await doc.embedJpg(op.logo) : await doc.embedPng(op.logo);
    } catch {
      logo = null;
    }
  }

  const titulo = op.borrador ? "Cotización (borrador)" : `Cotización ${op.folio}${op.revision > 1 ? ` rev. ${op.revision}` : ""}`;
  doc.setTitle(titulo);
  doc.setAuthor(s.emisor.razonSocial);
  doc.setSubject(`${AVISO_NO_FACTURA}`);
  doc.setCreator("Ríos de Manantiales");
  doc.setProducer("Ríos de Manantiales · portal");
  doc.setLanguage("es-CL");

  L.nuevaPagina();

  // ---------- Encabezado ----------
  const topY = L.y;
  let xTexto = M;
  if (logo) {
    L.pagina.drawImage(logo, { x: M, y: topY - 64, width: 64, height: 64 });
    xTexto = M + 76;
  }
  const e = s.emisor;
  // Recuadro del documento (a la derecha); el texto del emisor no debe invadirlo.
  const bw = 190;
  const bx = M + ANCHO - bw;
  const anchoEmisor = bx - xTexto - 12;
  let ye = topY - 12;
  for (const l of L.envolver(e.razonSocial, anchoEmisor, 10.5, negrita)) {
    L.texto(l, xTexto, ye, 10.5, { f: negrita });
    ye -= 13;
  }
  ye -= 1;
  const lineasEmisor = [
    `RUT ${formatearRut(e.rut) ?? e.rut}`,
    e.giro,
    e.direccion,
    [telefonoChile(e.telefono), e.correos[0]].filter(Boolean).join("   "),
    e.sitioWeb ?? "",
  ].filter((x) => x && x.trim());
  for (const linea of lineasEmisor) {
    for (const l of L.envolver(linea, anchoEmisor, 8)) {
      L.texto(l, xTexto, ye, 8, { color: GRIS });
      ye -= 11;
    }
  }

  const bh = 84;
  const by = topY - bh;
  L.pagina.drawRectangle({ x: bx, y: by, width: bw, height: bh, borderColor: MARINO, borderWidth: 1.2, color: BLANCO });
  L.texto("COTIZACIÓN", bx + bw / 2 - L.ancho("COTIZACIÓN", 15, negrita) / 2, topY - 22, 15, { f: negrita });
  if (op.borrador) {
    L.texto("BORRADOR - vista previa", bx + 12, topY - 42, 9, { f: negrita, color: AGUA });
    L.texto("Sin folio ni validez comercial", bx + 12, topY - 56, 8, { color: GRIS });
  } else {
    L.texto(`N° ${op.folio}`, bx + 12, topY - 40, 10, { f: negrita });
    if (op.revision > 1) L.texto(`Revisión ${op.revision}`, bx + bw - 12, topY - 40, 8.5, { color: AGUA, derecha: true, f: negrita });
  }
  L.texto(`Emisión: ${fechaConAnio(s.condiciones.fechaEmision)}`, bx + 12, topY - 68, 8);
  L.texto(`Válida hasta: ${fechaConAnio(s.condiciones.validaHasta)}`, bx + 12, topY - 79, 8, { f: negrita });

  L.y = Math.min(ye, by) - 14;
  L.pagina.drawLine({ start: { x: M, y: L.y }, end: { x: M + ANCHO, y: L.y }, thickness: 1, color: LINEA });
  L.y -= 18;

  // ---------- Destinatario y entrega ----------
  const d = s.destinatario;
  const col = ANCHO / 2 - 10;
  const yBloque = L.y;
  L.texto("Señor(es)", M, L.y, 8.5, { f: negrita, color: AGUA });
  L.y -= 13;
  const nombre = d.razonSocial || d.nombreContacto || "Sin nombre";
  for (const l of L.envolver(nombre, col, 10, negrita)) {
    L.texto(l, M, L.y, 10, { f: negrita });
    L.y -= 13;
  }
  const filasDest: [string, string | null][] = [
    ["RUT", d.rut ? formatearRut(d.rut) ?? d.rut : null],
    ["Giro", d.giro],
    ["Contacto", d.razonSocial && d.nombreContacto ? d.nombreContacto : null],
    ["Correo", d.correo],
    ["Teléfono", d.telefono],
    [d.direccion ? "Dirección" : "Comuna", [d.direccion, d.comuna].filter(Boolean).join(", ") || null],
  ];
  for (const [k, v] of filasDest) {
    if (!v) continue;
    L.texto(`${k}:`, M, L.y, 8.5, { color: GRIS });
    const ls = L.envolver(v, col - 58, 8.5);
    for (const l of ls) {
      L.texto(l, M + 58, L.y, 8.5);
      L.y -= 11.5;
    }
  }
  const yFinDest = L.y;

  L.y = yBloque;
  const xe = M + ANCHO / 2 + 10;
  L.texto("Entrega", xe, L.y, 8.5, { f: negrita, color: AGUA });
  L.y -= 13;
  const en = s.entrega;
  const filasEntrega: [string, string][] = [
    ["Comuna", en.comuna],
    ...(en.direccion ? ([["Dirección", en.direccion]] as [string, string][]) : []),
    ["Fecha", en.fechaIndicada ? fechaLarga(en.fechaEntrega) : `Desde el ${fechaLarga(en.fechaEntrega)}, a coordinar`],
    ["Horario", en.ventana],
    ["Modalidad", FRECUENCIA[en.frecuencia] ?? en.frecuencia],
  ];
  for (const [k, v] of filasEntrega) {
    L.texto(`${k}:`, xe, L.y, 8.5, { color: GRIS });
    for (const l of L.envolver(v, col - 58, 8.5)) {
      L.texto(l, xe + 58, L.y, 8.5);
      L.y -= 11.5;
    }
  }
  L.y = Math.min(L.y, yFinDest) - 14;

  // ---------- Detalle ----------
  const cols = { cant: M + 8, desc: M + 48, unit: M + ANCHO - 170, dcto: M + ANCHO - 92, total: M + ANCHO - 8 };
  const encabezadoTabla = () => {
    L.pagina.drawRectangle({ x: M, y: L.y - 6, width: ANCHO, height: 20, color: MARINO });
    L.texto("Cant.", cols.cant, L.y, 8.5, { f: negrita, color: BLANCO });
    L.texto("Descripción", cols.desc, L.y, 8.5, { f: negrita, color: BLANCO });
    L.texto("Precio unit. neto", cols.unit, L.y, 8.5, { f: negrita, color: BLANCO, derecha: true });
    L.texto("Desc.", cols.dcto, L.y, 8.5, { f: negrita, color: BLANCO, derecha: true });
    L.texto("Total neto", cols.total, L.y, 8.5, { f: negrita, color: BLANCO, derecha: true });
    L.y -= 22;
  };
  L.asegurar(60);
  encabezadoTabla();
  s.lineas.forEach((l, i) => {
    const desc = L.envolver(l.nombre, cols.unit - 80 - cols.desc, 9);
    const alto = desc.length * 12 + 8;
    L.asegurar(alto, encabezadoTabla);
    if (i % 2 === 1) L.pagina.drawRectangle({ x: M, y: L.y - alto + 12, width: ANCHO, height: alto, color: CELESTE });
    L.texto(String(l.cantidad), cols.cant, L.y, 9);
    desc.forEach((t, j) => L.texto(t, cols.desc, L.y - j * 12, 9));
    L.texto(clp(l.precioUnitarioNeto), cols.unit, L.y, 9, { derecha: true });
    L.texto(l.descuentoPorcentaje > 0 ? `${l.descuentoPorcentaje} %` : "-", cols.dcto, L.y, 9, { derecha: true });
    L.texto(clp(l.totalLineaNeto), cols.total, L.y, 9, { derecha: true });
    L.y -= alto;
  });
  L.pagina.drawLine({ start: { x: M, y: L.y + 6 }, end: { x: M + ANCHO, y: L.y + 6 }, thickness: 1, color: LINEA });
  L.y -= 8;

  // ---------- Totales ----------
  const t = s.totales;
  const filasTot: [string, string, boolean][] = [
    ["Subtotal neto", clp(t.subtotalNeto), false],
    ...(t.descuentoNeto > 0 ? ([["Descuentos", `-${clp(t.descuentoNeto)}`, false]] as [string, string, boolean][]) : []),
    ["Despacho", t.despachoNeto === 0 ? "Sin costo" : clp(t.despachoNeto), false],
    ["Neto", clp(t.netoAfecto), false],
    [`IVA ${Math.round(t.tasaIva * 100)} %`, clp(t.iva), false],
    ["Total", clp(t.total), true],
  ];
  L.asegurar(filasTot.length * 15 + 20);
  const xt = M + ANCHO - 200;
  for (const [k, v, fuerte] of filasTot) {
    if (fuerte) {
      L.y -= 4;
      L.pagina.drawRectangle({ x: xt - 8, y: L.y - 7, width: 208, height: 22, color: CELESTE });
    }
    L.texto(k, xt, L.y, fuerte ? 11 : 9, { f: fuerte ? negrita : regular });
    L.texto(v, M + ANCHO - 8, L.y, fuerte ? 11 : 9, { f: fuerte ? negrita : regular, derecha: true });
    L.y -= fuerte ? 22 : 14;
  }
  L.y -= 6;

  // ---------- Condiciones ----------
  const titulo2 = (t2: string) => {
    L.asegurar(30);
    L.texto(t2, M, L.y, 9.5, { f: negrita, color: AGUA });
    L.y -= 14;
  };
  titulo2("Condiciones comerciales");
  const c = s.condiciones;
  const condiciones: [string, string][] = [
    ["Condición de pago", c.condicionPago],
    ["Medios de pago", ((t2) => t2.charAt(0).toUpperCase() + t2.slice(1))(c.mediosPago.join(" o "))],
    ["Vigencia", `${c.vigenciaDias} días, hasta el ${fechaConAnio(c.validaHasta)}`],
    ["Precios", "En pesos chilenos. Valores netos más IVA, salvo el total."],
  ];
  for (const [k, v] of condiciones) {
    L.asegurar(12);
    L.texto(`${k}:`, M, L.y, 8.5, { f: negrita });
    const ls = L.envolver(v, ANCHO - 110, 8.5);
    ls.forEach((l, j) => {
      if (j > 0) L.asegurar(11.5);
      L.texto(l, M + 110, L.y, 8.5);
      L.y -= 11.5;
    });
  }
  if (c.observaciones) {
    L.y -= 4;
    titulo2("Observaciones");
    L.parrafo(c.observaciones, M, ANCHO, 8.5);
  }
  if (e.condicionesGenerales) {
    L.y -= 4;
    titulo2("Condiciones generales");
    L.parrafo(e.condicionesGenerales, M, ANCHO, 8, { color: GRIS });
  }
  const b = e.datosBancarios;
  if (b && b.banco && b.numeroCuenta) {
    L.y -= 4;
    titulo2("Datos para transferencia");
    const filasB: [string, string | null][] = [
      ["Banco", b.banco],
      ["Tipo de cuenta", b.tipoCuenta],
      ["N° de cuenta", b.numeroCuenta],
      ["Titular", b.titular],
      ["RUT", b.rutTitular ? formatearRut(b.rutTitular) : null],
      ["Correo de aviso", b.correoPagos],
    ];
    for (const [k, v] of filasB) {
      if (!v) continue;
      L.asegurar(12);
      L.texto(`${k}:`, M, L.y, 8.5, { color: GRIS });
      L.texto(v, M + 110, L.y, 8.5);
      L.y -= 11.5;
    }
  }

  // ---------- Pie y marca de agua en todas las páginas ----------
  const paginas = doc.getPages();
  paginas.forEach((pg, i) => {
    L.pagina = pg;
    pg.drawLine({ start: { x: M, y: M + 18 }, end: { x: M + ANCHO, y: M + 18 }, thickness: 0.8, color: LINEA });
    L.texto(AVISO_NO_FACTURA, M, M + 6, 7.5, { color: GRIS });
    L.texto(`${op.borrador ? "Borrador" : op.folio}  ·  Página ${i + 1} de ${paginas.length}`, M + ANCHO, M - 6, 7.5, { color: GRIS, derecha: true });
    if (op.borrador) {
      pg.drawText("BORRADOR", {
        x: 100,
        y: 285,
        size: 90,
        font: negrita,
        color: rgb(0.85, 0.9, 0.96),
        rotate: degrees(35),
        opacity: 0.55,
      });
    }
  });

  const bytes = await doc.save();
  return { bytes, textos: L.textos, paginas: paginas.length };
}
