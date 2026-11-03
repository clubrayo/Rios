import { describe, expect, it } from "vitest";
import { etiquetaPeriodo, finPeriodo, inicioPeriodo, porVendedor, rangoPorDefecto, resumir, type ComisionPedido, type MovimientoComision } from "@/lib/ventas/periodos";
import { leerFiltrosVentas } from "@/lib/ventas/filtros";
import { destinoPorRol } from "@/lib/auth/acceso";

const com = (x: Partial<ComisionPedido> & Pick<ComisionPedido, "numero" | "creadoEn">): ComisionPedido => ({
  comisionId: `c-${x.numero}`, pedidoId: `p-${x.numero}`, vendedorId: "v1", vendedorNombre: "Cristian", fechaProgramada: "2026-11-10",
  estadoPedido: "SOLICITADO", total: 10000, tasa: 0.2, baseTipo: "neto_total", baseMonto: 8403, monto: 1681,
  estado: "estimada", ganadaEn: null, anuladaEn: null, ...x,
});
let n = 0;
const mov = (numero: string, tipo: MovimientoComision["tipo"], efecto: number, creadoEn: string, vendedorId = "v1"): MovimientoComision => ({
  id: ++n, comisionId: `c-${numero}`, numero, vendedorId, tipo, efectoGanada: efecto, motivo: "", creadoEn,
});

describe("períodos en America/Santiago (semanas de lunes a domingo)", () => {
  it("inicio y fin de cada período", () => {
    expect(inicioPeriodo("2026-11-08", "semana")).toBe("2026-11-02"); // domingo → lunes anterior
    expect(inicioPeriodo("2026-11-09", "semana")).toBe("2026-11-09"); // lunes
    expect(finPeriodo("2026-11-02", "semana")).toBe("2026-11-08");
    expect(inicioPeriodo("2026-11-18", "mes")).toBe("2026-11-01");
    expect(finPeriodo("2026-02-01", "mes")).toBe("2026-02-28");
    expect(finPeriodo("2026-12-01", "mes")).toBe("2026-12-31");
    expect(inicioPeriodo("2026-11-18", "anio")).toBe("2026-01-01");
    expect(etiquetaPeriodo("2026-11-02", "semana")).toBe("lun 2 nov – dom 8 nov 2026");
    expect(etiquetaPeriodo("2026-11-01", "mes")).toBe("noviembre 2026");
    expect(etiquetaPeriodo("2026-11-03", "dia")).toBe("mar 3 nov 2026");
  });

  it("un pedido de las 23:30 en Chile cuenta ese día aunque en UTC ya sea el siguiente", () => {
    const r = resumir([com({ numero: "A", creadoEn: "2026-11-04T02:30:00Z" })], [], { agrupacion: "dia", desde: "2026-11-01", hasta: "2026-11-30" });
    expect(r.filas.map((f) => f.periodo)).toEqual(["2026-11-03"]);
  });

  it("rango por defecto: el mes en curso hasta hoy (hora de Chile)", () => {
    expect(rangoPorDefecto(new Date("2026-12-01T02:00:00Z"))).toEqual({ desde: "2026-11-01", hasta: "2026-11-30" });
  });
});

describe("resumen de pedidos y comisiones", () => {
  const comisiones = [
    com({ numero: "A", creadoEn: "2026-11-02T13:00:00Z", estado: "ganada", ganadaEn: "2026-11-10T15:00:00Z", estadoPedido: "ENTREGADO" }),
    com({ numero: "B", creadoEn: "2026-11-03T13:00:00Z", total: 20200, baseMonto: 16975, monto: 3395 }),
    com({ numero: "C", creadoEn: "2026-11-04T13:00:00Z", estado: "anulada", anuladaEn: "2026-11-05T13:00:00Z", estadoPedido: "ANULADO" }),
    com({ numero: "D", creadoEn: "2026-10-30T13:00:00Z", estado: "estimada" }),
  ];
  const movimientos = [
    mov("A", "ganada", 1681, "2026-11-10T15:00:00Z"),
    mov("D", "ganada", 1681, "2026-11-03T15:00:00Z"),
    mov("D", "reversa", -1681, "2026-11-12T15:00:00Z"),
    mov("B", "estimada", 0, "2026-11-03T13:00:00Z"),
  ];

  it("estimada por fecha de carga (sin anulados); ganada por fecha de reconocimiento, con reversas en su fecha", () => {
    const r = resumir(comisiones, movimientos, { agrupacion: "semana", desde: "2026-11-01", hasta: "2026-11-30" });
    expect(r.total).toMatchObject({ pedidos: 3, anulados: 1, montoPedidos: 30200, baseComision: 25378, estimada: 5076, ganada: 3362, reversas: -1681, ganadaNeta: 1681 });
    const s1 = r.filas.find((f) => f.periodo === "2026-11-02")!;
    expect(s1).toMatchObject({ pedidos: 3, estimada: 5076, ganada: 1681, reversas: 0 }); // D se ganó el 03-11 aunque se cargó en octubre
    const s2 = r.filas.find((f) => f.periodo === "2026-11-09")!;
    expect(s2).toMatchObject({ pedidos: 0, ganada: 1681, reversas: -1681, ganadaNeta: 0 });
    expect(r.pedidos.map((p) => p.numero)).toEqual(["C", "B", "A"]); // D se cargó en octubre
    expect(r.movimientos.every((m) => m.tipo === "ganada" || m.tipo === "reversa")).toBe(true);
  });

  it("filtrar por día no mezcla días; el total del mes cuadra con la suma de los días", () => {
    const mes = resumir(comisiones, movimientos, { agrupacion: "mes", desde: "2026-11-01", hasta: "2026-11-30" });
    const dias = resumir(comisiones, movimientos, { agrupacion: "dia", desde: "2026-11-01", hasta: "2026-11-30" });
    expect(mes.filas).toHaveLength(1);
    expect(dias.filas.reduce((a, f) => a + f.estimada, 0)).toBe(mes.total.estimada);
    expect(dias.filas.reduce((a, f) => a + f.ganadaNeta, 0)).toBe(mes.total.ganadaNeta);
  });

  it("totales por vendedor para la vista de Mauricio", () => {
    const otra = [...comisiones, com({ numero: "E", creadoEn: "2026-11-05T13:00:00Z", vendedorId: "v2", vendedorNombre: "Claudia" })];
    const t = porVendedor(otra, movimientos, { desde: "2026-11-01", hasta: "2026-11-30" });
    expect(t.map((x) => [x.nombre, x.pedidos, x.estimada])).toEqual([["Claudia", 1, 1681], ["Cristian", 3, 5076]]);
  });
});

describe("filtros y destino por rol", () => {
  it("valores no válidos vuelven al mes en curso; el vendedor solo si es un UUID", () => {
    const ahora = new Date("2026-11-03T15:00:00Z");
    expect(leerFiltrosVentas({ agrupar: "hora", desde: "2026-13-01", vendedor: "' or 1=1" }, ahora)).toEqual({ agrupacion: "dia", desde: "2026-11-01", hasta: "2026-11-03", vendedorId: undefined });
    expect(leerFiltrosVentas({ agrupar: "semana", desde: "2026-11-30", hasta: "2026-11-01" }, ahora)).toMatchObject({ desde: "2026-11-01", hasta: "2026-11-30" });
    expect(leerFiltrosVentas({ vendedor: "0b1d2c3e-1111-4222-8333-444455556666" }, ahora).vendedorId).toBe("0b1d2c3e-1111-4222-8333-444455556666");
  });

  it("el vendedor entra a /ventas y no puede ser redirigido al portal; un cliente no entra a /ventas", () => {
    expect(destinoPorRol({ esPropietario: false, esRepartidor: false, esVendedor: true }, null)).toBe("/ventas");
    expect(destinoPorRol({ esPropietario: false, esRepartidor: false, esVendedor: true }, "/ventas/nuevo")).toBe("/ventas/nuevo");
    expect(destinoPorRol({ esPropietario: false, esRepartidor: false, esVendedor: true }, "/portal/ventas")).toBe("/ventas");
    expect(destinoPorRol({ esPropietario: false, esRepartidor: false, esVendedor: false }, "/ventas")).toBe("/cuenta");
    expect(destinoPorRol({ esPropietario: true, esRepartidor: false, esVendedor: false }, "/portal/ventas")).toBe("/portal/ventas");
  });
});
