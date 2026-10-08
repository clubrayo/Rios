import { describe, expect, it } from "vitest";
import { cotizar, cotizacionVencida, primeraFechaEntrega, revalidarCotizacion } from "@/lib/pricing/engine";
import type { SolicitudCotizacion, TramoDescuento } from "@/lib/pricing/types";
import { AHORA, ctx, productos, reglas } from "./fixtures";

const base: SolicitudCotizacion = {
  comuna: "Quinta Normal",
  lineas: [{ productoId: "b20", cantidad: 10 }],
  frecuencia: "puntual",
  clienteConCreditoAutorizado: false,
};

const codigos = (r: ReturnType<typeof cotizar>) => (r.ok ? [] : r.errores.map((e) => e.codigo));

describe("cotización dentro de cobertura", () => {
  it("calcula neto, IVA 19 % y total sin despacho en la RM", () => {
    const r = cotizar(base, ctx());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const c = r.cotizacion;
    expect(c.subtotalNeto).toBe(25_000);
    expect(c.despachoNeto).toBe(0);
    expect(c.netoAfecto).toBe(25_000);
    expect(c.iva).toBe(4_750);
    expect(c.total).toBe(29_750);
    expect(c.validaHasta).toBe("2026-10-22"); // 15 días
    expect(c.condicionPago).toContain("transferencia o efectivo");
    expect(c.usaDatosDemo).toBe(false);
  });

  it("acepta comunas sin tildes ni mayúsculas", () => {
    expect(cotizar({ ...base, comuna: "  ÑUÑOA " }, ctx()).ok).toBe(true);
    expect(cotizar({ ...base, comuna: "nunoa" }, ctx()).ok).toBe(true);
  });

  it("redondea el IVA al peso", () => {
    const r = cotizar({ ...base, lineas: [{ productoId: "dusb", cantidad: 1 }] }, ctx());
    if (!r.ok) throw new Error("debió cotizar");
    expect(r.cotizacion.iva).toBe(Math.round(9990 * 0.19)); // 1898
    expect(r.cotizacion.total).toBe(9990 + 1898);
    expect(r.cotizacion.usaDatosDemo).toBe(true);
  });

  it("agrupa líneas repetidas del mismo producto", () => {
    const r = cotizar({ ...base, lineas: [{ productoId: "b20", cantidad: 4 }, { productoId: "b20", cantidad: 6 }] }, ctx());
    if (!r.ok) throw new Error("debió cotizar");
    expect(r.cotizacion.lineas).toHaveLength(1);
    expect(r.cotizacion.lineas[0]!.cantidad).toBe(10);
  });

  it("muestra crédito a 30 días solo si la ficha del cliente lo tiene autorizado", () => {
    const r = cotizar({ ...base, clienteConCreditoAutorizado: true }, ctx());
    if (!r.ok) throw new Error("debió cotizar");
    expect(r.cotizacion.condicionPago).toContain("30 días");
  });

  it("guarda una copia de las reglas usadas (no una referencia)", () => {
    const r = cotizar(base, ctx());
    if (!r.ok) throw new Error();
    expect(r.cotizacion.reglasAplicadas).toEqual(reglas);
    expect(r.cotizacion.reglasAplicadas).not.toBe(reglas);
  });
});

describe("solicitud fuera de cobertura", () => {
  it("rechaza comunas fuera de la RM", () => {
    expect(codigos(cotizar({ ...base, comuna: "Valparaíso" }, ctx()))).toContain("FUERA_COBERTURA");
  });
  it("rechaza comunas desactivadas desde el panel", () => {
    const c = ctx();
    c.coberturas = c.coberturas.map((x) => (x.comuna === "Tiltil" ? { ...x, activa: false } : x));
    expect(codigos(cotizar({ ...base, comuna: "Tiltil" }, c))).toContain("FUERA_COBERTURA");
  });
  it("suma un costo de despacho si la comuna lo tiene configurado, y le aplica IVA", () => {
    const c = ctx();
    c.coberturas = c.coberturas.map((x) => (x.comuna === "Paine" ? { ...x, costoDespachoNeto: 5000 } : x));
    const r = cotizar({ ...base, comuna: "Paine" }, c);
    if (!r.ok) throw new Error();
    expect(r.cotizacion.netoAfecto).toBe(30_000);
    expect(r.cotizacion.iva).toBe(5_700);
  });
});

describe("descuento por volumen", () => {
  const tramos: TramoDescuento[] = [
    { id: "t1", categoria: "bidon", cantidadMinima: 20, porcentaje: 5, soloRecurrente: false, activo: true },
    { id: "t2", categoria: "bidon", cantidadMinima: 50, porcentaje: 10, soloRecurrente: false, activo: true },
    { id: "t3", productoId: "b20", cantidadMinima: 10, porcentaje: 3, soloRecurrente: true, activo: true },
    { id: "t4", cantidadMinima: 1, porcentaje: 99, soloRecurrente: false, activo: false },
  ];

  it("sin tramos alcanzados no hay descuento", () => {
    const r = cotizar(base, ctx({ tramos }));
    if (!r.ok) throw new Error();
    expect(r.cotizacion.descuentoNeto).toBe(0);
  });

  it("aplica el mejor tramo sumando unidades de la categoría", () => {
    const r = cotizar({ ...base, lineas: [{ productoId: "b20", cantidad: 30 }, { productoId: "b10", cantidad: 25 }] }, ctx({ tramos }));
    if (!r.ok) throw new Error();
    // 55 bidones => 10 %
    expect(r.cotizacion.lineas.map((l) => l.descuentoPorcentaje)).toEqual([10, 10]);
    expect(r.cotizacion.descuentoNeto).toBe(7_500 + 3_750);
    expect(r.cotizacion.netoAfecto).toBe(75_000 + 37_500 - 11_250);
  });

  it("el tramo solo-recurrente no aplica a compras puntuales y sí a suministro recurrente", () => {
    const p = cotizar(base, ctx({ tramos }));
    const m = cotizar({ ...base, frecuencia: "mensual" }, ctx({ tramos }));
    if (!p.ok || !m.ok) throw new Error();
    expect(p.cotizacion.descuentoNeto).toBe(0);
    expect(m.cotizacion.lineas[0]!.tramoDescuentoId).toBe("t3");
  });

  it("ignora tramos inactivos y no aplica descuentos a otras categorías", () => {
    const r = cotizar({ ...base, lineas: [{ productoId: "dsm", cantidad: 1 }, { productoId: "b20", cantidad: 25 }] }, ctx({ tramos }));
    if (!r.ok) throw new Error();
    const dsm = r.cotizacion.lineas.find((l) => l.productoId === "dsm")!;
    expect(dsm.descuentoNeto).toBe(0);
  });
});

describe("producto sin stock y validaciones de catálogo", () => {
  it("rechaza cantidades sobre el stock de productos con control de stock", () => {
    expect(codigos(cotizar({ ...base, lineas: [{ productoId: "dsm", cantidad: 6 }] }, ctx()))).toContain("SIN_STOCK");
  });
  it("los bidones no controlan stock (la empresa informó stock permanente)", () => {
    expect(cotizar({ ...base, lineas: [{ productoId: "b20", cantidad: 400 }] }, ctx()).ok).toBe(true);
  });
  it("rechaza inactivos, inexistentes, sin precio y cantidades inválidas", () => {
    const r = cotizar(
      {
        ...base,
        lineas: [
          { productoId: "old", cantidad: 1 },
          { productoId: "xxx", cantidad: 1 },
          { productoId: "nop", cantidad: 1 },
          { productoId: "b20", cantidad: 0 },
          { productoId: "b10", cantidad: 1.5 },
        ],
      },
      ctx(),
    );
    expect(codigos(r)).toEqual(expect.arrayContaining(["PRODUCTO_INACTIVO", "PRODUCTO_NO_EXISTE", "PRECIO_NO_CONFIGURADO", "CANTIDAD_INVALIDA"]));
  });
  it("bloquea precios de demostración cuando la empresa desactiva el modo demo", () => {
    const r = cotizar({ ...base, lineas: [{ productoId: "dusb", cantidad: 1 }] }, ctx({ reglas: { ...reglas, permitirPreciosDemo: false } }));
    expect(codigos(r)).toContain("PRECIO_DEMO_NO_PERMITIDO");
  });
});

describe("límites del agente y pedido mínimo", () => {
  it("deriva a una persona sobre la cantidad máxima autónoma", () => {
    expect(codigos(cotizar({ ...base, lineas: [{ productoId: "b20", cantidad: 501 }] }, ctx()))).toContain("REQUIERE_ATENCION_HUMANA");
  });
  it("deriva a una persona sobre el monto máximo autónomo", () => {
    const r = cotizar(base, ctx({ reglas: { ...reglas, montoMaximoAutonomoNeto: 10_000 } }));
    expect(codigos(r)).toContain("REQUIERE_ATENCION_HUMANA");
  });
  it("aplica el pedido mínimo si se configura", () => {
    const r = cotizar({ ...base, lineas: [{ productoId: "b20", cantidad: 1 }] }, ctx({ reglas: { ...reglas, pedidoMinimoUnidades: 2 } }));
    expect(codigos(r)).toContain("BAJO_PEDIDO_MINIMO");
  });
});

describe("fecha de entrega: 24 h de anticipación, 08:00–17:00, días hábiles", () => {
  it("miércoles 10:00 => primera entrega jueves", () => {
    expect(primeraFechaEntrega(reglas, AHORA)).toBe("2026-10-08");
  });
  it("miércoles 18:00 => jueves 18:00 ya fuera de horario => viernes", () => {
    expect(primeraFechaEntrega(reglas, new Date("2026-10-07T21:00:00Z"))).toBe("2026-10-09");
  });
  it("viernes 10:00 => sábado no se reparte, lunes 12 es feriado de prueba => martes 13", () => {
    expect(primeraFechaEntrega(reglas, new Date("2026-10-09T13:00:00Z"))).toBe("2026-10-13");
  });
  it("rechaza fechas con menos de 24 h", () => {
    expect(codigos(cotizar({ ...base, fechaEntrega: "2026-10-07" }, ctx()))).toContain("FECHA_NO_DISPONIBLE");
  });
  it("rechaza fin de semana, feriados y fechas inválidas", () => {
    expect(codigos(cotizar({ ...base, fechaEntrega: "2026-10-10" }, ctx()))).toContain("FECHA_NO_DISPONIBLE");
    expect(codigos(cotizar({ ...base, fechaEntrega: "2026-10-12" }, ctx()))).toContain("FECHA_NO_DISPONIBLE");
    expect(codigos(cotizar({ ...base, fechaEntrega: "2026-02-30" }, ctx()))).toContain("FECHA_INVALIDA");
  });
  it("acepta una fecha hábil válida", () => {
    const r = cotizar({ ...base, fechaEntrega: "2026-10-14" }, ctx());
    if (!r.ok) throw new Error();
    expect(r.cotizacion.fechaEntrega).toBe("2026-10-14");
    expect(r.cotizacion.ventanaEntrega).toBe("08:00 a 17:00");
  });
});

describe("cotización vencida y revalidación al aceptar", () => {
  const sol: SolicitudCotizacion = { ...base, fechaEntrega: "2026-10-14" };
  const original = (() => {
    const r = cotizar(sol, ctx());
    if (!r.ok) throw new Error();
    return r.cotizacion;
  })();

  it("vigente hasta el último día inclusive, vencida al día siguiente", () => {
    expect(cotizacionVencida("2026-10-22", new Date("2026-10-23T02:59:00Z"))).toBe(false); // 22 oct 23:59 Chile
    expect(cotizacionVencida("2026-10-22", new Date("2026-10-23T03:01:00Z"))).toBe(true);
  });
  it("no se puede aceptar una cotización vencida", () => {
    const r = revalidarCotizacion(original, sol, ctx({ ahora: new Date("2026-10-25T13:00:00Z") }));
    expect(r).toMatchObject({ ok: false, motivo: "VENCIDA" });
  });
  it("se acepta si nada cambió", () => {
    expect(revalidarCotizacion(original, sol, ctx({ ahora: new Date("2026-10-08T13:00:00Z") }))).toEqual({ ok: true });
  });
  it("exige nueva versión si cambió el precio", () => {
    const nuevos = productos.map((p) => (p.id === "b20" ? { ...p, precioNeto: 2700 } : p));
    const r = revalidarCotizacion(original, sol, ctx({ productos: nuevos, ahora: new Date("2026-10-08T13:00:00Z") }));
    expect(r).toMatchObject({ ok: false, motivo: "CONDICIONES_CAMBIARON" });
  });
  it("exige nueva versión si la fecha de entrega ya no es alcanzable", () => {
    const r = revalidarCotizacion(original, sol, ctx({ ahora: new Date("2026-10-14T13:00:00Z") }));
    expect(r).toMatchObject({ ok: false, motivo: "YA_NO_COTIZABLE" });
  });
});
