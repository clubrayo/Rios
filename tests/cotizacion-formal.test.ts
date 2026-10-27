import { writeFileSync } from "node:fs";
import { LOGO_PDF_JPG_BASE64 } from "@/lib/pdf/logo";
import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { calcularFormal } from "@/lib/cotizacion-formal/calculo";
import { esquemaBorrador, type Borrador } from "@/lib/cotizacion-formal/esquema";
import { datosFaltantes } from "@/lib/cotizacion-formal/faltantes";
import { construirSnapshot } from "@/lib/cotizacion-formal/snapshot";
import type { Destinatario, Emisor } from "@/lib/cotizacion-formal/tipos";
import { AVISO_NO_FACTURA, generarPdfCotizacion } from "@/lib/pdf/cotizacion";
import { COBERTURAS_DEMO, PRODUCTOS_DEMO, REGLAS_DEMO } from "@/lib/datos/demo";
import { telefonoWhatsApp } from "@/lib/chile/telefono";

const AHORA = new Date("2026-10-09T13:00:00Z"); // viernes 10:00 en Santiago
const ctx = { productos: PRODUCTOS_DEMO, coberturas: COBERTURAS_DEMO, reglas: REGLAS_DEMO, ahora: AHORA };
const borrador = (b: Record<string, unknown>): Borrador => esquemaBorrador.parse(b);

const emisor: Emisor = {
  razonSocial: "AGUA PURIFICADA RIOS DE MANANTIALES SPA",
  nombreFantasia: "Ríos de Manantiales",
  rut: "77169576-0",
  giro: "Comercialización de agua purificada envasada",
  direccion: "Manantiales 6083, Quinta Normal, Santiago",
  telefono: "+56985006457",
  correos: ["ventas1@riosdemanantiales.cl"],
  sitioWeb: "https://riosdemanantiales.cl",
  condicionesGenerales: null,
  datosBancarios: null,
};

const contacto: Destinatario = {
  id: "e1",
  tipo: "persona",
  rut: null,
  razon_social: null,
  nombre_fantasia: null,
  nombre_contacto: "Juan Pérez",
  giro: null,
  correo: null,
  telefono: "+56 9 1111 2222",
  direccion: null,
  comuna: "Ñuñoa",
  canal_origen: "whatsapp",
  credito_autorizado: false,
};

describe("cálculo de cotización formal con el motor existente", () => {
  it("usa precios de catálogo y calcula neto, IVA y total", () => {
    const r = calcularFormal(borrador({ lineas: [{ productoId: "bid-20", cantidad: 10 }], comuna: "Ñuñoa" }), ctx, { paraEmitir: true });
    if (!r.ok || !("cotizacion" in r)) throw new Error(JSON.stringify(r));
    expect(r.cotizacion.netoAfecto).toBe(25_000);
    expect(r.cotizacion.iva).toBe(4_750);
    expect(r.cotizacion.total).toBe(29_750);
    expect(r.cotizacion.validaHasta).toBe("2026-10-24");
  });

  it("aplica precio acordado, descuento por línea y despacho manual", () => {
    const r = calcularFormal(
      borrador({
        lineas: [
          { productoId: "bid-20", cantidad: 40, precioUnitarioNeto: 2500, descuentoPorcentaje: 5 },
          { productoId: "dis-ped-co", cantidad: 1, precioUnitarioNeto: 110_000 },
        ],
        comuna: "Lampa",
        despachoNeto: 8000,
        vigenciaDias: 30,
      }),
      ctx,
      { paraEmitir: true },
    );
    if (!r.ok || !("cotizacion" in r)) throw new Error(JSON.stringify(r));
    const c = r.cotizacion;
    expect(c.lineas.map((l) => [l.precioUnitarioNeto, l.descuentoNeto])).toEqual([[2500, 5000], [110_000, 0]]);
    expect(c.subtotalNeto).toBe(210_000);
    expect(c.descuentoNeto).toBe(5_000);
    expect(c.despachoNeto).toBe(8_000);
    expect(c.netoAfecto).toBe(213_000);
    expect(c.iva).toBe(40_470);
    expect(c.total).toBe(253_470);
    expect(c.validaHasta).toBe("2026-11-08");
    expect(c.usaDatosDemo).toBe(false);
  });

  it("no permite emitir con precios de demostración, pero sí calcular el borrador", () => {
    const b = borrador({ lineas: [{ productoId: "dis-sob", cantidad: 1 }], comuna: "Santiago" });
    const emitir = calcularFormal(b, ctx, { paraEmitir: true });
    expect(emitir.ok).toBe(false);
    if (!emitir.ok && "errores" in emitir) expect(emitir.errores[0]!.codigo).toBe("PRECIO_DEMO_NO_PERMITIDO");
    expect(calcularFormal(b, ctx, { paraEmitir: false }).ok).toBe(true);
  });

  it("el crédito a 30 días lo decide el propietario y se puede reemplazar el texto de pago", () => {
    const r = calcularFormal(borrador({ lineas: [{ productoId: "bid-10", cantidad: 10 }], comuna: "Maipú", credito: true }), ctx, { paraEmitir: true });
    if (!r.ok || !("cotizacion" in r)) throw new Error();
    expect(r.cotizacion.condicionPago).toContain("30 días");
    const r2 = calcularFormal(borrador({ lineas: [{ productoId: "bid-10", cantidad: 10 }], comuna: "Maipú", condicionPago: "50 % al confirmar y 50 % contra entrega" }), ctx, { paraEmitir: true });
    if (!r2.ok || !("cotizacion" in r2)) throw new Error();
    expect(r2.cotizacion.condicionPago).toBe("50 % al confirmar y 50 % contra entrega");
  });

  it("informa lo que falta en un borrador incompleto y rechaza comunas sin cobertura", () => {
    expect(calcularFormal(borrador({}), ctx, { paraEmitir: false })).toMatchObject({ ok: false, incompleto: true });
    const fuera = calcularFormal(borrador({ lineas: [{ productoId: "bid-20", cantidad: 1 }], comuna: "Rancagua" }), ctx, { paraEmitir: true });
    expect(fuera.ok).toBe(false);
    if (!fuera.ok && "errores" in fuera) expect(fuera.errores[0]!.codigo).toBe("FUERA_COBERTURA");
  });

  it("el esquema rechaza montos, productos repetidos y descuentos fuera de rango", () => {
    expect(esquemaBorrador.safeParse({ total: 1 }).success).toBe(false);
    expect(esquemaBorrador.safeParse({ lineas: [{ productoId: "bid-20", cantidad: 1, iva: 0 }] }).success).toBe(false);
    expect(esquemaBorrador.safeParse({ lineas: [{ productoId: "bid-20", cantidad: 1 }, { productoId: "bid-20", cantidad: 2 }] }).success).toBe(false);
    expect(esquemaBorrador.safeParse({ lineas: [{ productoId: "bid-20", cantidad: 1, descuentoPorcentaje: 80 }] }).success).toBe(false);
    expect(esquemaBorrador.safeParse({ lineas: [{ productoId: "bid-20", cantidad: 1, precioUnitarioNeto: 10.5 }] }).success).toBe(false);
  });
});

describe("datos faltantes para emitir y enviar", () => {
  it("un contacto preliminar de WhatsApp puede recibir cotización por WhatsApp, no por correo", () => {
    const f = datosFaltantes(contacto, borrador({ lineas: [{ productoId: "bid-20", cantidad: 1 }], comuna: "Ñuñoa" }), emisor);
    expect(f.paraEmitir).toEqual([]);
    expect(f.paraWhatsapp).toEqual([]);
    expect(f.paraCorreo).toEqual(["Correo del destinatario"]);
    expect(f.recomendados).toContain("Datos bancarios para transferencia (Configuración); el PDF saldrá sin ellos");
  });
  it("una empresa sin RUT ni razón social se puede emitir, pero se recomienda completarla", () => {
    const f = datosFaltantes({ ...contacto, tipo: "empresa" }, borrador({ lineas: [{ productoId: "bid-20", cantidad: 1 }], comuna: "Ñuñoa" }), emisor);
    expect(f.paraEmitir).toEqual([]);
    expect(f.recomendados).toEqual(expect.arrayContaining(["RUT de la empresa", "Razón social"]));
  });
  it("sin productos ni comuna no se puede emitir", () => {
    const f = datosFaltantes(contacto, borrador({}), emisor);
    expect(f.paraEmitir).toEqual(["Al menos un producto", "Comuna de despacho"]);
  });
  it("reconoce móviles chilenos para WhatsApp", () => {
    expect(telefonoWhatsApp("+56 9 8500 6457")).toBe("56985006457");
    expect(telefonoWhatsApp("985006457")).toBe("56985006457");
    expect(telefonoWhatsApp("22 123 4567")).toBeNull();
    expect(telefonoWhatsApp(null)).toBeNull();
  });
});

describe("PDF de cotización", () => {
  const logo = Buffer.from(LOGO_PDF_JPG_BASE64, "base64");
  const b = borrador({
    lineas: [
      { productoId: "bid-20", cantidad: 40, precioUnitarioNeto: 2500, descuentoPorcentaje: 5 },
      { productoId: "bid-10", cantidad: 7 },
    ],
    comuna: "Ñuñoa",
    direccion: "Av. Irarrázaval 1234, oficina 5",
    observaciones: "Entrega por acceso de proveedores. Llamar 15 minutos antes.",
  });
  const calculo = (() => {
    const r = calcularFormal(b, ctx, { paraEmitir: true });
    if (!r.ok || !("cotizacion" in r)) throw new Error();
    return r.cotizacion;
  })();
  const empresa: Destinatario = { ...contacto, tipo: "empresa", rut: "76000001-9", razon_social: "OFICINAS ÑUÑOA LIMITADA", giro: "Servicios", correo: "compras@oficinas.cl" };
  const snapshot = construirSnapshot({ emisor, destinatario: empresa, borrador: b, calculo });

  it("genera un PDF válido con logo, datos reales, folio, detalle, totales y aviso de que no es factura", async () => {
    const pdf = await generarPdfCotizacion(snapshot, { folio: "COT-2026-000123", revision: 2, borrador: false, logo: logo });
    expect(Buffer.from(pdf.bytes.slice(0, 5)).toString()).toBe("%PDF-");
    const doc = await PDFDocument.load(pdf.bytes);
    expect(doc.getPageCount()).toBe(1);
    expect(doc.getTitle()).toBe("Cotización COT-2026-000123 rev. 2");
    expect(doc.getSubject()).toBe(AVISO_NO_FACTURA);
    const todo = pdf.textos.join(" ");
    for (const t of [
      "COTIZACIÓN", "N° COT-2026-000123", "Revisión 2",
      "AGUA PURIFICADA RIOS DE MANANTIALES SPA", "RUT 77.169.576-0",
      "OFICINAS ÑUÑOA LIMITADA", "76.000.001-9", "Av. Irarrázaval 1234, oficina 5",
      "Bidón 20 litros", "$2.500", "5 %", "$95.000", "Bidón 10 litros", "$11.200",
      "Subtotal neto", "Descuentos", "IVA 19 %", "$126.378", AVISO_NO_FACTURA,
      "Entrega por acceso de proveedores. Llamar 15 minutos antes.",
    ]) {
      expect(todo).toContain(t);
    }
    expect(todo).not.toMatch(/factura electr[oó]nica N/i);
    expect(todo).not.toContain("Datos para transferencia"); // no configurados: no se inventan
  });

  it("incluye los datos bancarios solo cuando están configurados", async () => {
    const conBanco = construirSnapshot({
      emisor: { ...emisor, datosBancarios: { banco: "Banco de prueba", tipoCuenta: "Corriente", numeroCuenta: "000123", titular: "Ríos de Manantiales SpA", rutTitular: "77169576-0", correoPagos: null } },
      destinatario: empresa,
      borrador: b,
      calculo,
    });
    const pdf = await generarPdfCotizacion(conBanco, { folio: "COT-2026-000124", revision: 1, borrador: false, logo: logo });
    expect(pdf.textos).toEqual(expect.arrayContaining(["Datos para transferencia", "Banco de prueba", "000123"]));
  });

  it("la vista previa de un borrador se marca como borrador y no lleva folio", async () => {
    const pdf = await generarPdfCotizacion(snapshot, { folio: null, revision: 1, borrador: true, logo: logo });
    const todo = pdf.textos.join(" ");
    expect(todo).toContain("BORRADOR - vista previa");
    expect(todo).toContain("Sin folio ni validez comercial");
    expect(todo).not.toContain("N° ");
  });

  it("pagina automáticamente cuando hay muchas líneas y reemplaza caracteres no imprimibles", async () => {
    const muchas = { ...snapshot, lineas: Array.from({ length: 45 }, (_, i) => ({ ...snapshot.lineas[0]!, nombre: `Producto de prueba ${i + 1} 💧` })) };
    const pdf = await generarPdfCotizacion(muchas, { folio: "COT-2026-000125", revision: 1, borrador: false, logo: null });
    expect(pdf.paginas).toBeGreaterThan(1);
    expect(pdf.textos.join("\n")).toContain(`Página 2 de ${pdf.paginas}`);
    expect(pdf.textos.join("\n")).toContain("Producto de prueba 45 ?");
    if (process.env.PDF_SALIDA) {
      writeFileSync(`${process.env.PDF_SALIDA}/cotizacion-larga.pdf`, pdf.bytes);
      const normal = await generarPdfCotizacion(snapshot, { folio: "COT-2026-000123", revision: 2, borrador: false, logo: logo });
      writeFileSync(`${process.env.PDF_SALIDA}/cotizacion.pdf`, normal.bytes);
      const prev = await generarPdfCotizacion(snapshot, { folio: null, revision: 1, borrador: true, logo: logo });
      writeFileSync(`${process.env.PDF_SALIDA}/borrador.pdf`, prev.bytes);
    }
  });
});
