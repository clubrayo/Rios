import { describe, expect, it } from "vitest";
import { cotizarPublico, disponibilidad } from "@/lib/cotizador/servicio";
import { mensajeWhatsApp } from "@/lib/cotizador/whatsapp";
import { fuenteDemo } from "@/lib/datos/demo";
import { obtenerFuente } from "@/lib/datos/fuente";
import { crearLimitador } from "@/lib/limite";
import { clp, fechaLarga, telefonoChile } from "@/lib/formato";
import { enlaceWhatsApp } from "@/lib/enlaces";

const AHORA = new Date("2026-10-07T13:00:00Z"); // miércoles 10:00 en Santiago
/** Primer código de regla comercial; falla si la respuesta fue otra cosa. */
function codigo(r: Awaited<ReturnType<typeof cotizarPublico>>): string {
  if (r.ok || r.tipo !== "regla_comercial") throw new Error("se esperaba un error de regla comercial: " + JSON.stringify(r));
  return r.errores[0]!.codigo;
}

const base = { comuna: "Quinta Normal", lineas: [{ productoId: "bid-20", cantidad: 10 }], frecuencia: "puntual" };

describe("cotizador público conectado al motor", () => {
  it("cotiza con los datos DEMO: 10 bidones de 20 L", async () => {
    const r = await cotizarPublico(base, fuenteDemo, AHORA);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.modo).toBe("demo");
    expect(r.cotizacion.lineas[0]!.precioUnitarioNeto).toBe(2_500); // precio real para empresas (26-10-2026)
    expect(r.cotizacion.netoAfecto).toBe(25_000);
    expect(r.cotizacion.iva).toBe(4_750);
    expect(r.cotizacion.total).toBe(29_750);
    expect(r.cotizacion.despachoNeto).toBe(0);
    expect(r.cotizacion.fechaEntrega).toBe("2026-10-08");
    expect(r.cotizacion.usaDatosDemo).toBe(false); // solo bidones: precios reales
  });

  it("cotiza bidones de 10 L con su precio real", async () => {
    const r = await cotizarPublico({ ...base, lineas: [{ productoId: "bid-10", cantidad: 10 }] }, fuenteDemo, AHORA);
    if (!r.ok) throw new Error();
    expect(r.cotizacion.lineas[0]!.precioUnitarioNeto).toBe(1_600);
    expect(r.cotizacion.netoAfecto).toBe(16_000);
    expect(r.cotizacion.iva).toBe(3_040);
    expect(r.cotizacion.total).toBe(19_040);
  });

  it("pedido mínimo de empresas: 10 bidones de cualquier formato (los dispensadores no suman)", async () => {
    const poco = await cotizarPublico({ ...base, lineas: [{ productoId: "bid-10", cantidad: 9 }] }, fuenteDemo, AHORA);
    expect(poco.ok).toBe(false);
    expect(JSON.stringify(poco)).toContain("El pedido mínimo es de 10 bidones (de cualquier formato).");
    const mixto = await cotizarPublico({ ...base, lineas: [{ productoId: "bid-20", cantidad: 6 }, { productoId: "bid-10", cantidad: 4 }] }, fuenteDemo, AHORA);
    expect(mixto.ok).toBe(true);
    const conDispensador = await cotizarPublico({ ...base, lineas: [{ productoId: "bid-20", cantidad: 9 }, { productoId: "dis-sob", cantidad: 1 }] }, fuenteDemo, AHORA);
    expect(conDispensador.ok).toBe(false);
  });

  it("cotiza varios productos y suma bien", async () => {
    const r = await cotizarPublico(
      { ...base, lineas: [{ productoId: "bid-20", cantidad: 20 }, { productoId: "dis-ped-co", cantidad: 2 }] },
      fuenteDemo,
      AHORA,
    );
    if (!r.ok) throw new Error(JSON.stringify(r));
    expect(r.cotizacion.netoAfecto).toBe(20 * 2500 + 2 * 120_000);
    expect(r.cotizacion.usaDatosDemo).toBe(true); // incluye un dispensador con precio demo
    expect(r.cotizacion.total).toBe(r.cotizacion.netoAfecto + Math.round(r.cotizacion.netoAfecto * 0.19));
  });

  it("rechaza campos que intentan fijar precio, total, descuento o crédito", async () => {
    for (const extra of [{ precio: 1 }, { total: 1 }, { descuento: 50 }, { clienteConCreditoAutorizado: true }]) {
      const r = await cotizarPublico({ ...base, ...extra }, fuenteDemo, AHORA);
      expect(r).toMatchObject({ ok: false, tipo: "entrada_invalida" });
    }
    const r = await cotizarPublico({ ...base, lineas: [{ productoId: "bid-20", cantidad: 1, precioNeto: 1 }] }, fuenteDemo, AHORA);
    expect(r).toMatchObject({ ok: false, tipo: "entrada_invalida" });
  });

  it("no expone la copia interna de reglas ni límites del agente", async () => {
    const r = await cotizarPublico(base, fuenteDemo, AHORA);
    if (!r.ok) throw new Error();
    expect(r.cotizacion).not.toHaveProperty("reglasAplicadas");
    expect(JSON.stringify(r)).not.toContain("montoMaximoAutonomoNeto");
  });

  it("el público nunca obtiene crédito a 30 días", async () => {
    const r = await cotizarPublico(base, fuenteDemo, AHORA);
    if (!r.ok) throw new Error();
    expect(r.cotizacion.condicionPago).toBe("Pago al contado: transferencia o efectivo");
  });

  it("valida cantidades, frecuencia y fecha", async () => {
    const malos = [
      { ...base, lineas: [{ productoId: "bid-20", cantidad: 0 }] },
      { ...base, lineas: [{ productoId: "bid-20", cantidad: 2.5 }] },
      { ...base, lineas: [{ productoId: "bid-20", cantidad: "10" }] },
      { ...base, lineas: [] },
      { ...base, frecuencia: "diaria" },
      { ...base, fechaEntrega: "08-10-2026" },
      "texto",
      null,
    ];
    for (const m of malos) expect((await cotizarPublico(m, fuenteDemo, AHORA)).ok).toBe(false);
  });

  it("informa fuera de cobertura, producto inexistente y derivación a una persona", async () => {
    const fuera = await cotizarPublico({ ...base, comuna: "Rancagua" }, fuenteDemo, AHORA);
    expect(codigo(fuera)).toBe("FUERA_COBERTURA");

    const inexistente = await cotizarPublico({ ...base, lineas: [{ productoId: "xyz", cantidad: 1 }] }, fuenteDemo, AHORA);
    expect(codigo(inexistente)).toBe("PRODUCTO_NO_EXISTE");

    const grande = await cotizarPublico({ ...base, lineas: [{ productoId: "bid-20", cantidad: 600 }] }, fuenteDemo, AHORA);
    expect(codigo(grande)).toBe("REQUIERE_ATENCION_HUMANA");
  });

  it("respeta la fecha pedida si es hábil y rechaza fechas con menos de 24 h", async () => {
    const ok = await cotizarPublico({ ...base, fechaEntrega: "2026-10-14" }, fuenteDemo, AHORA);
    if (!ok.ok) throw new Error();
    expect(ok.cotizacion.fechaEntrega).toBe("2026-10-14");
    const hoy = await cotizarPublico({ ...base, fechaEntrega: "2026-10-07" }, fuenteDemo, AHORA);
    expect(codigo(hoy)).toBe("FECHA_NO_DISPONIBLE");
  });

  it("informa la primera fecha disponible", async () => {
    expect((await disponibilidad(fuenteDemo, AHORA)).primeraFecha).toBe("2026-10-08");
  });

  it("los datos DEMO no se alteran entre solicitudes", async () => {
    const productos = await fuenteDemo.productos();
    productos[0]!.precioNeto = 1;
    const r = await cotizarPublico(base, fuenteDemo, AHORA);
    if (!r.ok) throw new Error();
    expect(r.cotizacion.lineas[0]!.precioUnitarioNeto).toBe(2500);
  });
});

describe("fuente de datos", () => {
  it("por defecto usa DEMO", () => {
    expect(obtenerFuente("demo").modo).toBe("demo");
  });
  it("el modo supabase exige credenciales y no cae en silencio a datos DEMO", () => {
    expect(() => obtenerFuente("supabase")).toThrow(/requiere NEXT_PUBLIC_SUPABASE_URL/);
    expect(() => obtenerFuente("otro")).toThrow(/no es válido/);
  });
});

describe("límite de solicitudes", () => {
  it("bloquea sobre el máximo y libera al pasar la ventana", () => {
    const permitir = crearLimitador(3, 1000);
    expect([permitir("ip", 0), permitir("ip", 10), permitir("ip", 20), permitir("ip", 30)]).toEqual([true, true, true, false]);
    expect(permitir("otra", 30)).toBe(true);
    expect(permitir("ip", 1500)).toBe(true);
  });
});

describe("formato y enlaces", () => {
  it("formatea pesos, fechas y teléfono", () => {
    expect(clp(29750)).toBe("$29.750");
    expect(clp(1_234_567)).toBe("$1.234.567");
    expect(fechaLarga("2026-10-08")).toBe("jueves 8 de octubre");
    expect(fechaLarga("2026-10-11")).toBe("domingo 11 de octubre");
    expect(telefonoChile("+56985006457")).toBe("+56 9 8500 6457");
  });
  it("arma el enlace y el mensaje de WhatsApp", async () => {
    expect(enlaceWhatsApp("+56 9 8500 6457")).toBe("https://wa.me/56985006457");
    const r = await cotizarPublico(base, fuenteDemo, AHORA);
    if (!r.ok) throw new Error();
    const m = mensajeWhatsApp(r.cotizacion, clp);
    expect(m).toContain("10 × Bidón 20 litros");
    expect(m).toContain("$29.750");
    expect(enlaceWhatsApp("56985006457", m)).toMatch(/^https:\/\/wa\.me\/56985006457\?text=Hola%2C/);
  });
});
