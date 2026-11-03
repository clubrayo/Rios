import { describe, expect, it } from "vitest";
import { calcularPedido, ivaExacto, netoDe, type ContextoCalculo } from "@/lib/domicilio/calculo";
import { esDiaOperativo, fechasDisponibles, primeraFechaEntrega, siguienteDiaOperativo, type Calendario } from "@/lib/domicilio/calendario";
import { estadoAtencion, siguientePaso, describirAtencion } from "@/lib/domicilio/horario";
import { aRpcPedido, esquemaPedidoDomicilio, esquemaSeguimiento, telefonoCl } from "@/lib/domicilio/esquema";
import { tipoPorFirma } from "@/lib/domicilio/archivo";
import { CONFIG_DOMICILIO_DEMO } from "@/lib/domicilio/servicio";
import { HORARIO_ATENCION, HORARIO_REPARTO } from "@/lib/datos/demo";
import { describirHorario } from "@/lib/chile/horario-semana";
import type { ProductoDomicilio } from "@/lib/domicilio/tipos";

const prod = (sku: string, precio: number | null, extra: Partial<ProductoDomicilio> = {}): ProductoDomicilio => ({
  id: sku.toLowerCase(), sku, nombre: sku, categoria: "bidon", descripcion: "", precioFinal: precio,
  activo: true, ventaDomicilio: true, retornable: false, precioEnvaseFinal: null, unidadesCarga: 1, ...extra,
});

/** Productos y reglas REALES informados el 26-10-2026 (precios finales a domicilio). */
const ctx = (extra: Partial<ContextoCalculo> = {}): ContextoCalculo => ({
  productos: [
    prod("BID-20", 2500, { retornable: true, precioEnvaseFinal: 2600 }),
    prod("BID-10", 1600, { retornable: true, precioEnvaseFinal: 2100 }),
    prod("DIS-SOB", null, { categoria: "dispensador" }),
  ],
  coberturas: [{ comuna: "Quinta Normal", costoDespachoNeto: 0, activa: true }, { comuna: "Lampa", costoDespachoNeto: 3000, activa: true }, { comuna: "Tiltil", costoDespachoNeto: 0, activa: false }],
  config: CONFIG_DOMICILIO_DEMO,
  tasaIva: 0.19,
  ...extra,
});

describe("cálculo del pedido a domicilio (paridad con cotizar_pedido_domicilio)", () => {
  it("4 recargas de 20 L = $10.000 con IVA incluido; desglose $8.403 + $1.597 (mismos valores que la prueba SQL)", () => {
    const r = calcularPedido([{ productoId: "bid-20", cantidad: 4 }], "quinta normal", ctx());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r).toMatchObject({ preciosConIva: true, subtotal: 10_000, envases: 0, despacho: 0, total: 10_000, neto: 8403, iva: 1597, unidades: 4, carga: 4 });
    expect(r.lineas[0]).toMatchObject({ precioUnitario: 2500, total: 10_000, envasesEntregados: 4, envasesComprados: 0 });
  });

  it("aritmética entera: IVA y neto contenido iguales a Postgres", () => {
    expect(ivaExacto(7950, 0.19)).toBe(1511);
    expect(ivaExacto(100, 0.19)).toBe(19);
    expect(netoDe(10_000, 0.19)).toBe(8403);
    expect(netoDe(5100, 0.19)).toBe(4286);
    expect(netoDe(0, 0.19)).toBe(0);
  });

  it("sin envase para cambiar: recarga + envase nuevo = $5.100 (20 L) y $3.700 (10 L)", () => {
    const r20 = calcularPedido([{ productoId: "bid-20", cantidad: 4, envasesEntregados: 2 }], "Quinta Normal", ctx());
    expect(r20.ok && r20).toMatchObject({ envases: 5200, total: 15_200 });
    expect(r20.ok && r20.lineas[0]!.envasesComprados).toBe(2);
    const r10 = calcularPedido([{ productoId: "bid-10", cantidad: 4, envasesEntregados: 0 }], "Quinta Normal", ctx());
    expect(r10.ok && r10.total).toBe(4 * 3700);
  });

  it("mínimo de 4 bidones de cualquier formato", () => {
    const poco = calcularPedido([{ productoId: "bid-20", cantidad: 3 }], "Quinta Normal", ctx());
    expect(!poco.ok && poco.errores).toEqual(["El pedido mínimo a domicilio es de 4 bidones (de cualquier formato)."]);
    const mixto = calcularPedido([{ productoId: "bid-20", cantidad: 2 }, { productoId: "bid-10", cantidad: 2 }], "Quinta Normal", ctx());
    expect(mixto.ok && mixto.total).toBe(8200);
  });

  it("un despacho configurado (neto) se suma con su IVA", () => {
    const r = calcularPedido([{ productoId: "bid-10", cantidad: 4 }], "Lampa", ctx());
    expect(r.ok && r).toMatchObject({ despachoNeto: 3000, despacho: 3570, total: 4 * 1600 + 3570 });
  });

  it("rechaza comunas sin cobertura, productos sin precio a domicilio, duplicados y cantidades no enteras", () => {
    const r = calcularPedido([
      { productoId: "bid-20", cantidad: 1.5 },
      { productoId: "dis-sob", cantidad: 1 },
      { productoId: "bid-10", cantidad: 4 },
      { productoId: "bid-10", cantidad: 4 },
    ], "Tiltil", ctx());
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errores).toContain("Las cantidades deben ser números enteros entre 1 y 1000.");
    expect(r.errores).toContain("DIS-SOB aún no tiene precio a domicilio.");
    expect(r.errores).toContain("Cada producto puede aparecer una sola vez.");
    expect(r.errores).toContain('No tenemos despacho configurado para la comuna "Tiltil".');
  });

  it("ignora cualquier precio enviado por el cliente", () => {
    const r = calcularPedido([{ productoId: "bid-20", cantidad: 4, precioUnitario: 1, precioNeto: 1 } as never], "Quinta Normal", ctx());
    expect(r.ok && r.subtotal).toBe(10_000);
  });

  it("envases: no se entregan más que los bidones; sin envase a la venta, el recambio es obligatorio", () => {
    expect(calcularPedido([{ productoId: "bid-20", cantidad: 4, envasesEntregados: 5 }], "Quinta Normal", ctx()).ok).toBe(false);
    const soloRecambio = ctx({ productos: [prod("BID-20", 2500, { retornable: true, precioEnvaseFinal: null })] });
    const r = calcularPedido([{ productoId: "bid-20", cantidad: 4, envasesEntregados: 3 }], "Quinta Normal", soloRecambio);
    expect(!r.ok && r.errores).toEqual(["Para BID-20 debes entregar un envase vacío por cada bidón."]);
  });

  it("respeta el máximo y el monto mínimo configurados", () => {
    const c = ctx({ config: { ...CONFIG_DOMICILIO_DEMO, maxUnidadesPorPedido: 5, montoMinimoNeto: 9000 } });
    const mucho = calcularPedido([{ productoId: "bid-20", cantidad: 6 }], "Quinta Normal", c);
    expect(!mucho.ok && mucho.errores[0]).toMatch(/más de 5 unidades/);
    const poco = calcularPedido([{ productoId: "bid-20", cantidad: 4 }], "Quinta Normal", c);
    expect(!poco.ok && poco.errores).toEqual(["El pedido no alcanza el monto mínimo."]);
  });
});

describe("calendario configurable con horario por día", () => {
  // Horario real (03-11-2026): atención y reparto L-V 08:30-17:30; sin sábados, domingos ni feriados.
  const cal: Calendario = { diasEntrega: [1, 2, 3, 4, 5], sinEntrega: ["2026-12-08", "2027-06-28"], extra: [], horario: HORARIO_REPARTO, anticipacionHoras: 24, horaFinEntrega: 18, zona: "America/Santiago" };

  it("un feriado gana sobre el día habitual; sábado y domingo no hay reparto", () => {
    expect(esDiaOperativo("2026-12-07", cal)).toBe(true);
    expect(esDiaOperativo("2026-12-08", cal)).toBe(false); // feriado (martes)
    expect(esDiaOperativo("2026-12-12", cal)).toBe(false); // sábado
    expect(esDiaOperativo("2026-12-13", cal)).toBe(false); // domingo
  });

  it("NO_ENTREGADO: viernes → lunes; viernes antes de un lunes feriado → martes (igual que la prueba SQL)", () => {
    expect(siguienteDiaOperativo("2026-12-11", cal)).toBe("2026-12-14");
    expect(siguienteDiaOperativo("2026-12-07", cal)).toBe("2026-12-09");
    expect(siguienteDiaOperativo("2027-06-25", cal)).toBe("2027-06-29");
  });

  it("primera fecha: 24 h y la hora de término del día (17:30); viernes tarde, sábado y lunes feriado — igual que la prueba SQL", () => {
    expect(primeraFechaEntrega(new Date("2027-01-07T20:00:00Z"), cal)).toBe("2027-01-08"); // jue 17:00 → vie 17:00 < 17:30
    expect(primeraFechaEntrega(new Date("2027-01-07T20:45:00Z"), cal)).toBe("2027-01-11"); // jue 17:45 → vie 17:45 → lunes
    expect(primeraFechaEntrega(new Date("2027-01-08T20:45:00Z"), cal)).toBe("2027-01-11"); // vie 17:45 → sáb → lunes
    expect(primeraFechaEntrega(new Date("2027-01-09T13:00:00Z"), cal)).toBe("2027-01-11"); // sáb 10:00 → dom → lunes
    expect(primeraFechaEntrega(new Date("2027-06-25T22:00:00Z"), cal)).toBe("2027-06-29"); // vie 18:00, lunes 28 feriado → martes
  });

  it("solo ofrece fechas operativas (sin sábados, domingos ni feriados) dentro del máximo de reserva", () => {
    const f = fechasDisponibles(new Date("2026-12-03T12:00:00Z"), cal, 7).map((x) => x.fecha);
    expect(f).toEqual(["2026-12-04", "2026-12-07", "2026-12-09", "2026-12-10"]);
  });

  it("describe el horario agrupando días iguales", () => {
    expect(describirHorario(HORARIO_REPARTO)).toBe("lunes a viernes de 08:30 a 17:30");
    expect(describirHorario(HORARIO_ATENCION, true)).toBe("lun a vie 08:30–17:30");
    expect(describirHorario({ "1": { inicio: "08:30", fin: "17:30" }, "6": { inicio: "09:00", fin: "14:00" } })).toBe("lunes de 08:30 a 17:30 y sábados de 09:00 a 14:00");
    expect(describirHorario({})).toBeNull();
  });
});

describe("mensaje de siguiente paso según horario de atención (L-V 08:30-17:30, sin feriados)", () => {
  const atencion = HORARIO_ATENCION;

  it("viernes después de las 17:30: será atendido el lunes a partir de las 08:30", () => {
    const viernes = new Date("2026-11-06T21:00:00Z"); // viernes 18:00 en Santiago
    expect(estadoAtencion(atencion, viernes)).toMatchObject({ configurado: true, abierto: false, proximaFecha: "2026-11-09", proximaHora: "08:30", esHoy: false });
    const s = siguientePaso({ numero: "PD-2026-000001", medioPago: "efectivo", atencion, ahora: viernes, hayDatosTransferencia: false });
    const texto = s.pasos.join(" ");
    expect(texto).toMatch(/fuera de nuestro horario de atención \(lunes a viernes de 08:30 a 17:30\)/);
    expect(texto).toMatch(/será atendido el siguiente día hábil, lunes 9 de noviembre, a partir de las 08:30/);
    expect(texto).toMatch(/pendiente de confirmación/);
  });

  it("sábado: no hay atención; se atiende el lunes (o el martes si el lunes es feriado)", () => {
    expect(estadoAtencion(atencion, new Date("2026-11-07T14:00:00Z"))).toMatchObject({ abierto: false, proximaFecha: "2026-11-09", proximaHora: "08:30" });
    const sabadoAntesDeFeriado = new Date("2027-06-26T15:00:00Z");
    expect(estadoAtencion(atencion, sabadoAntesDeFeriado, "America/Santiago", ["2027-06-28"])).toMatchObject({ abierto: false, proximaFecha: "2027-06-29" });
    const s = siguientePaso({ numero: "PD-2027-000001", medioPago: "efectivo", atencion, ahora: sabadoAntesDeFeriado, feriados: ["2027-06-28"], hayDatosTransferencia: false });
    expect(s.pasos.join(" ")).toMatch(/martes 29 de junio, a partir de las 08:30/);
  });

  it("lunes feriado en horario hábil: cerrado, se atiende el martes", () => {
    expect(estadoAtencion(atencion, new Date("2027-06-28T14:00:00Z"), "America/Santiago", ["2027-06-28"])).toMatchObject({ abierto: false, proximaFecha: "2027-06-29", proximaHora: "08:30" });
  });

  it("dentro del horario está abierto; a las 17:30 ya cerró", () => {
    expect(estadoAtencion(atencion, new Date("2026-11-04T12:00:00Z"))).toEqual({ configurado: true, abierto: true }); // mié 09:00
    expect(estadoAtencion(atencion, new Date("2026-11-04T20:29:00Z"))).toEqual({ configurado: true, abierto: true }); // mié 17:29
    expect(estadoAtencion(atencion, new Date("2026-11-04T20:30:00Z"))).toMatchObject({ abierto: false, proximaFecha: "2026-11-05" }); // mié 17:30
  });

  it("antes de abrir el mismo día dice 'hoy a partir de las 08:30'; sin horario no promete hora", () => {
    const temprano = new Date("2026-11-04T10:00:00Z"); // mié 07:00
    expect(estadoAtencion(atencion, temprano)).toMatchObject({ abierto: false, esHoy: true, proximaHora: "08:30" });
    expect(siguientePaso({ numero: "X", medioPago: "efectivo", atencion, ahora: temprano, hayDatosTransferencia: false }).pasos.join(" ")).toMatch(/hoy a partir de las 08:30/);
    expect(estadoAtencion(null, new Date())).toEqual({ configurado: false });
    expect(describirAtencion(null)).toBeNull();
  });

  it("con transferencia avisa que el comprobante no confirma automáticamente", () => {
    const s = siguientePaso({ numero: "PD-2026-000002", medioPago: "transferencia", atencion, ahora: new Date("2026-10-22T15:00:00Z"), hayDatosTransferencia: true });
    expect(s.pasos.join(" ")).toMatch(/no confirma el pedido automáticamente/);
  });
});

describe("formulario de pedido", () => {
  const base = {
    idempotencyKey: "6f1c2b8e-1d2a-4c3b-9e8f-0a1b2c3d4e5f",
    solicitanteNombre: "Ana Pérez",
    solicitanteTelefono: "9 1234 5678",
    mismoReceptor: false,
    destinatarioNombre: "Luis Soto",
    destinatarioTelefono: "+56 2 2345 6789",
    direccion: "Av. Siempre Viva 742",
    comuna: "Quinta Normal",
    fechaEntrega: "2026-10-23",
    medioPago: "transferencia",
    lineas: [{ productoId: "bid-20", cantidad: 4 }],
    aceptaContacto: true,
  };

  it("pedido con solicitante y destinatario distintos", () => {
    const v = esquemaPedidoDomicilio.parse(base);
    const rpc = aRpcPedido(v);
    expect(rpc.solicitanteTelefono).toBe("+56912345678");
    expect(rpc.destinatarioNombre).toBe("Luis Soto");
    expect(rpc.destinatarioTelefono).toBe("+56223456789");
    expect(rpc).not.toHaveProperty("sitioWeb");
  });

  it("'quien solicita también recibe' no exige ni envía datos del destinatario", () => {
    const v = esquemaPedidoDomicilio.parse({ ...base, mismoReceptor: true, destinatarioNombre: undefined, destinatarioTelefono: undefined });
    expect(aRpcPedido(v)).toMatchObject({ mismoReceptor: true, destinatarioNombre: null, destinatarioTelefono: null });
  });

  it("exige datos del destinatario cuando es otra persona", () => {
    const r = esquemaPedidoDomicilio.safeParse({ ...base, destinatarioNombre: "", destinatarioTelefono: "123" });
    expect(r.success).toBe(false);
    expect(r.error?.issues.map((i) => i.path[0])).toEqual(expect.arrayContaining(["destinatarioNombre", "destinatarioTelefono"]));
  });

  it("valida teléfonos, fecha, medio de pago y consentimiento", () => {
    expect(telefonoCl("+56 9 8500 6457")).toBe("+56985006457");
    expect(telefonoCl("12345")).toBeNull();
    expect(esquemaPedidoDomicilio.safeParse({ ...base, fechaEntrega: "2026-02-30" }).success).toBe(false);
    expect(esquemaPedidoDomicilio.safeParse({ ...base, medioPago: "cheque" }).success).toBe(false);
    expect(esquemaPedidoDomicilio.safeParse({ ...base, aceptaContacto: false }).success).toBe(false);
    expect(esquemaPedidoDomicilio.safeParse({ ...base, idempotencyKey: "x" }).success).toBe(false);
  });

  it("seguimiento exige número y token con formato válido", () => {
    expect(esquemaSeguimiento.safeParse({ numero: "PD-2026-000001", token: "a".repeat(48) }).success).toBe(true);
    expect(esquemaSeguimiento.safeParse({ numero: "PD-2026-000001", token: "a".repeat(47) }).success).toBe(false);
  });

  it("los comprobantes se verifican por firma, no por extensión", () => {
    expect(tipoPorFirma(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(tipoPorFirma(new TextEncoder().encode("%PDF-1.7"))).toBe("application/pdf");
    expect(tipoPorFirma(new TextEncoder().encode("<html>"))).toBeNull();
  });
});
