import { describe, expect, it } from "vitest";
import { aRpcPedido, atribucionVenta, esquemaPedidoDomicilio, vendedorDeAtribucion } from "@/lib/domicilio/esquema";
import { ingresoEfectivo, textoAtribuidaA, textoEventoCreado, textoIngresadoPor } from "@/lib/ventas/atribucion";
import { resumir, type ComisionPedido } from "@/lib/ventas/periodos";

const V1 = "3f2a1b0c-9d8e-4f7a-8b6c-5d4e3f2a1b0c";

const pedido = {
  idempotencyKey: "6f1c2b8e-1d2a-4c3b-9e8f-0a1b2c3d4e5f",
  solicitanteNombre: "Ana Pérez",
  solicitanteTelefono: "9 1234 5678",
  mismoReceptor: true,
  direccion: "Av. Siempre Viva 742",
  comuna: "Quinta Normal",
  fechaEntrega: "2027-01-08",
  medioPago: "transferencia",
  lineas: [{ productoId: "bid-20", cantidad: 4 }],
  aceptaContacto: true,
};

describe("Venta atribuida a (pedido del propietario)", () => {
  it("acepta venta propia o el id de un vendedor, y es obligatoria", () => {
    expect(atribucionVenta.safeParse("propietario").success).toBe(true);
    expect(atribucionVenta.safeParse(V1).success).toBe(true);
    expect(atribucionVenta.safeParse(undefined).success).toBe(false);
    expect(atribucionVenta.safeParse("").success).toBe(false);
    expect(atribucionVenta.safeParse("Cristian Lizama").success).toBe(false);
    expect(atribucionVenta.safeParse("vendedor").success).toBe(false);
    expect(atribucionVenta.safeParse({ id: V1 }).success).toBe(false);
  });

  it("venta propia no envía vendedor; un vendedor se envía por su id", () => {
    expect(vendedorDeAtribucion("propietario")).toBeNull();
    expect(vendedorDeAtribucion(V1.toUpperCase())).toBe(V1);
  });

  it("la atribución nunca viaja dentro del pedido: los campos de vendedor del cuerpo se descartan", () => {
    const v = esquemaPedidoDomicilio.parse({ ...pedido, ventaAtribuidaA: V1, vendedorId: V1, vendedor_id: V1, origen: "vendedor", creado_por: V1 });
    const rpc = aRpcPedido(v) as Record<string, unknown>;
    for (const k of ["ventaAtribuidaA", "vendedorId", "vendedor_id", "origen", "creado_por", "ingresado_por"]) expect(rpc).not.toHaveProperty(k);
  });
});

describe("Ingresado por / Venta atribuida a", () => {
  it("pedido de Mauricio como venta propia", () => {
    const d = { origen: "propietario", ingresadoPor: "propietario", vendedor: null };
    expect(textoIngresadoPor(d)).toBe("Mauricio Ríos (propietario)");
    expect(textoAtribuidaA(d)).toBe("Mauricio Ríos (venta propia)");
  });

  it("pedido de Mauricio atribuido a un vendedor: son dos datos distintos", () => {
    const d = { origen: "vendedor", ingresadoPor: "propietario", vendedor: "Cristian Lizama" };
    expect(textoIngresadoPor(d)).toBe("Mauricio Ríos (propietario)");
    expect(textoAtribuidaA(d)).toBe("Cristian Lizama (vendedor)");
  });

  it("pedido del vendedor y pedido web", () => {
    expect(textoIngresadoPor({ origen: "vendedor", ingresadoPor: "vendedor", vendedor: "Claudia Godoy" })).toBe("Claudia Godoy (vendedor)");
    expect(textoAtribuidaA({ origen: "web", ingresadoPor: "cliente", vendedor: null })).toBe("Venta web (sin vendedor)");
    expect(textoIngresadoPor({ origen: "web", ingresadoPor: "cliente", vendedor: null })).toBe("El cliente (formulario web)");
  });

  it("pedidos anteriores (sin ingresado_por) se deducen del origen sin reescribirlos", () => {
    expect(ingresoEfectivo({ origen: "vendedor", ingresadoPor: null })).toBe("vendedor");
    expect(ingresoEfectivo({ origen: "propietario", ingresadoPor: null })).toBe("propietario");
    expect(ingresoEfectivo({ origen: "web", ingresadoPor: null })).toBe("cliente");
    expect(textoIngresadoPor({ origen: "empresa", ingresadoPor: null, vendedor: null })).toBe("Mauricio Ríos (al aceptar la cotización)");
  });

  it("historial del evento de creación", () => {
    expect(textoEventoCreado({ origen: "vendedor", ingresadoPor: "propietario", vendedor: "Cristian Lizama", atribuidoA: "Cristian Lizama" }))
      .toBe("ingresado por Mauricio · venta atribuida a Cristian Lizama");
    expect(textoEventoCreado({ origen: "propietario", ingresadoPor: "propietario" })).toBe("ingresado por Mauricio · venta propia");
    expect(textoEventoCreado({ origen: "vendedor", vendedor: "Claudia Godoy" })).toBe("ingresado por Claudia Godoy");
    expect(textoEventoCreado({ origen: "web" })).toBeNull();
  });
});

describe("Comisiones de ventas atribuidas por Mauricio", () => {
  const com = (numero: string, ingresadoPor: string | null): ComisionPedido => ({
    comisionId: `c-${numero}`, pedidoId: `p-${numero}`, numero, vendedorId: "v1", vendedorNombre: "Cristian", creadoEn: "2026-12-14T13:00:00Z",
    fechaProgramada: "2026-12-16", estadoPedido: "SOLICITADO", total: 10000, tasa: 0.2, baseTipo: "neto_total", baseMonto: 8403, monto: 1681,
    estado: "estimada", ganadaEn: null, anuladaEn: null, ingresadoPor,
  });

  it("cuentan igual que las del vendedor en los resúmenes diario, semanal, mensual y anual", () => {
    for (const agrupacion of ["dia", "semana", "mes", "anio"] as const) {
      const r = resumir([com("PD-1", "vendedor"), com("PD-2", "propietario")], [], { agrupacion, desde: "2026-01-01", hasta: "2026-12-31" });
      expect(r.total.pedidos).toBe(2);
      expect(r.total.estimada).toBe(3362);
    }
  });
});
