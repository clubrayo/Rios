import { describe, expect, it, vi } from "vitest";
import { armarManifiesto, montoPendiente, AVISO_MANIFIESTO, type FilaPedido } from "@/lib/reparto/manifiesto";
import { enlaceGoogleMaps, enlaceWaze } from "@/lib/reparto/navegacion";
import { configMapas, geocodificar, optimizarRuta } from "@/lib/reparto/mapas/ors";
import { secretoCoincide, secretoDeEncabezado } from "@/lib/reparto/proceso";
import { generarPdfManifiesto } from "@/lib/pdf/manifiesto";
import { cierreParada, leerCoordenadas, configuracionOperacion, programarPedidoEmpresa } from "@/lib/portal/esquemas-operacion";
import { destinoPorRol } from "@/lib/auth/acceso";

const pedido = (id: string, extra: Partial<FilaPedido> = {}): FilaPedido => ({
  id, numero: `PD-2026-00000${id}`, solicitante_nombre: "Ana", solicitante_telefono: "+56912345678", mismo_receptor: false,
  destinatario_nombre: "Luis", destinatario_telefono: "+56987654321", direccion: `Calle ${id}`, comuna: "Quinta Normal",
  referencias: null, instrucciones: null, observaciones: null, notas_internas: null, lat: -33.43, lng: -70.69, geo_estado: "ubicado",
  estado: "SOLICITADO", confirmacion: "confirmado", medio_pago: "efectivo", pago_estado: "pendiente", total: 9461, monto_pagado: 0, ...extra,
});

const datos = () => ({
  ruta: { id: "r1", numero: "R-20261023-01", fecha: "2026-10-23", estado: "en_reparto" as const, orden_fuente: "aproximado" as const, orden_detalle: null, distancia_m: null, duracion_s: null, iniciada_en: null, cerrada_en: null, vehiculo_id: "v1", repartidor_id: "rep1" },
  vehiculo: { id: "v1", nombre: "Camioneta", patente: "AB1234", capacidad_unidades: "30" },
  repartidor: { id: "rep1", nombre: "Pedro", telefono: null },
  paradas: [
    { id: "p2", ruta_id: "r1", pedido_id: "2", orden: 2, estado: "pendiente" as const, carga: "2", cerrada_en: null },
    { id: "p1", ruta_id: "r1", pedido_id: "1", orden: 1, estado: "entregado" as const, carga: 3, cerrada_en: "2026-10-23T14:00:00Z" },
    { id: "p3", ruta_id: "r1", pedido_id: "3", orden: 3, estado: "retirada" as const, carga: 5, cerrada_en: null },
  ],
  pedidos: [pedido("1", { pago_estado: "pagado", monto_pagado: 9461 }), pedido("2", { lat: null, lng: null, geo_estado: "pendiente", monto_pagado: 4000 }), pedido("3")],
  lineas: [
    { pedido_id: "1", sku: "BID-20", nombre: "Bidón 20 litros", cantidad: 3, retornable: true, envases_entregados: 3, envases_comprados: 0 },
    { pedido_id: "2", sku: "BID-20", nombre: "Bidón 20 litros", cantidad: 2, retornable: true, envases_entregados: 1, envases_comprados: 1 },
    { pedido_id: "3", sku: "BID-10", nombre: "Bidón 10 litros", cantidad: 5, retornable: false, envases_entregados: 0, envases_comprados: 0 },
  ],
  intentos: [{ id: "i1", parada_id: "p1", resultado: "ENTREGADO" as const, receptor: "Luis", motivo: null, observaciones: null, nueva_fecha: null, registrado_en: "2026-10-23T14:00:00Z", pago_declarado: null }],
});

describe("manifiesto", () => {
  it("ordena paradas, excluye las retiradas y conserva los cierres", () => {
    const m = armarManifiesto(datos());
    expect(m.paradas.map((p) => p.id)).toEqual(["p1", "p2"]);
    expect(m.paradas[0]!.cierre?.receptor).toBe("Luis");
    expect(m.resumen).toMatchObject({ paradas: 2, pendientes: 1, entregadas: 1, cargaTotal: 5, sinUbicacion: 1, porCobrar: 5461 });
  });

  it("resume la carga del vehículo por producto, con envases a retirar", () => {
    const m = armarManifiesto(datos());
    expect(m.carga).toEqual([{ sku: "BID-20", nombre: "Bidón 20 litros", cantidad: 5, envasesARetirar: 4 }]);
  });

  it("monto pendiente: cero si está pagado; nunca negativo", () => {
    expect(montoPendiente({ pago_estado: "pagado", total: 100, monto_pagado: 0 })).toBe(0);
    expect(montoPendiente({ pago_estado: "pendiente", total: 100, monto_pagado: 150 })).toBe(0);
    expect(montoPendiente({ pago_estado: "en_revision", total: 100, monto_pagado: 30 })).toBe(70);
  });

  it("el PDF se identifica como documento operativo interno, no factura ni guía", async () => {
    const pdf = await generarPdfManifiesto(armarManifiesto(datos()), "Ríos de Manantiales", new Date("2026-10-23T03:30:00Z"));
    const texto = pdf.textos.join("\n");
    expect(texto).toContain("DOCUMENTO OPERATIVO INTERNO · NO ES FACTURA NI GUÍA DE DESPACHO");
    expect(texto).toContain(AVISO_MANIFIESTO);
    expect(texto).toContain("R-20261023-01");
    expect(texto).toContain("SIN UBICACIÓN VALIDADA");
    expect(texto).toMatch(/por cobrar \$5\.461/);
    expect(Buffer.from(pdf.bytes.slice(0, 4)).toString()).toBe("%PDF");
  });
});

describe("navegación", () => {
  it("usa coordenadas si existen y si no la dirección", () => {
    expect(enlaceGoogleMaps({ lat: -33.4, lng: -70.6, direccion: "x", comuna: "y" })).toContain("destination=-33.4%2C-70.6");
    expect(enlaceWaze({ lat: null, lng: null, direccion: "Manantiales 6083", comuna: "Quinta Normal" })).toContain("q=Manantiales%206083");
  });
});

describe("servicio de mapas (OpenRouteService) con respuestas simuladas", () => {
  const cfg = configMapas({ MAPAS_PROVEEDOR: "ors", ORS_API_KEY: "clave" })!;

  it("sin proveedor configurado no hay adaptador", () => {
    expect(configMapas({})).toBeNull();
    expect(configMapas({ MAPAS_PROVEEDOR: "ors" })).toBeNull();
  });

  it("geocodifica dentro de la RM y descarta coincidencias imprecisas", async () => {
    const ok = vi.fn(async () => new Response(JSON.stringify({ features: [{ geometry: { coordinates: [-70.69, -33.43] }, properties: { label: "Manantiales 6083", confidence: 0.9, layer: "address" } }] })));
    expect(await geocodificar(cfg, "Manantiales 6083", "Quinta Normal", ok as never)).toMatchObject({ lat: -33.43, lng: -70.69 });
    expect(String((ok.mock.calls[0] as unknown[])[0])).toContain("boundary.country=CL");
    const comuna = vi.fn(async () => new Response(JSON.stringify({ features: [{ geometry: { coordinates: [-70.69, -33.43] }, properties: { confidence: 1, layer: "locality" } }] })));
    expect(await geocodificar(cfg, "x", "Quinta Normal", comuna as never)).toBeNull();
    const lejos = vi.fn(async () => new Response(JSON.stringify({ features: [{ geometry: { coordinates: [-73.05, -36.82] }, properties: { confidence: 1, layer: "address" } }] })));
    expect(await geocodificar(cfg, "x", "y", lejos as never)).toBeNull();
  });

  it("optimiza con punto de salida, capacidad y ventana horaria, y devuelve el orden", async () => {
    let cuerpo: Record<string, unknown> = {};
    const f = vi.fn(async (_u: string, init: RequestInit) => {
      cuerpo = JSON.parse(String(init.body));
      return new Response(JSON.stringify({ code: 0, summary: { distance: 12000, duration: 3600 }, routes: [{ steps: [{ type: "start" }, { type: "job", job: 2 }, { type: "job", job: 1 }, { type: "end" }] }], unassigned: [{ id: 3 }] }));
    });
    const r = await optimizarRuta(cfg, {
      deposito: { lat: -33.43, lng: -70.7 }, regresar: true, capacidad: 30, ventana: { inicio: 8 * 3600, fin: 17 * 3600 }, servicioMin: 5,
      paradas: [{ id: "a", lat: -33.4, lng: -70.6, carga: 2 }, { id: "b", lat: -33.5, lng: -70.7, carga: 0.5 }, { id: "c", lat: -33.6, lng: -70.8, carga: 40 }],
    }, f as never);
    expect(r).toEqual({ orden: ["b", "a"], sinAsignar: ["c"], distanciaM: 12000, duracionS: 3600 });
    expect(cuerpo).toMatchObject({ vehicles: [{ capacity: [3000], start: [-70.7, -33.43], end: [-70.7, -33.43], time_window: [28800, 61200] }] });
    expect((cuerpo.jobs as { delivery: number[] }[])[1]!.delivery).toEqual([50]);
  });

  it("informa el límite de cuota", async () => {
    const f = vi.fn(async () => new Response("", { status: 429 }));
    await expect(optimizarRuta(cfg, { deposito: { lat: 0, lng: 0 }, regresar: false, capacidad: 1, ventana: null, servicioMin: 5, paradas: [{ id: "a", lat: 0, lng: 0, carga: 1 }] }, f as never)).rejects.toThrow(/límite/);
  });
});

describe("proceso programado de las 00:30", () => {
  it("exige Authorization: Bearer con el secreto (≥ 32 caracteres)", () => {
    const s = "x".repeat(40);
    expect(secretoDeEncabezado(`Bearer ${s}`)).toBe(s);
    expect(secretoDeEncabezado("Bearer corto")).toBeNull();
    expect(secretoDeEncabezado(null)).toBeNull();
    expect(secretoCoincide(s, s)).toBe(true);
    expect(secretoCoincide(s, "y".repeat(40))).toBe(false);
    expect(secretoCoincide(s, undefined)).toBe(false);
    expect(secretoCoincide("corto", "corto")).toBe(false);
  });
});

describe("cierre de parada y configuración", () => {
  const k = "6f1c2b8e-1d2a-4c3b-9e8f-0a1b2c3d4e5f";
  it("ENTREGADO exige receptor; NO_ENTREGADO motivo; CAMBIO_DE_FECHA nueva fecha y motivo", () => {
    expect(cierreParada.safeParse({ resultado: "ENTREGADO", idempotencyKey: k }).success).toBe(false);
    expect(cierreParada.safeParse({ resultado: "ENTREGADO", receptor: "Luis", idempotencyKey: k }).success).toBe(true);
    expect(cierreParada.safeParse({ resultado: "NO_ENTREGADO", idempotencyKey: k }).success).toBe(false);
    expect(cierreParada.safeParse({ resultado: "CAMBIO_DE_FECHA", motivo: "Cliente pidió", idempotencyKey: k }).success).toBe(false);
    expect(cierreParada.safeParse({ resultado: "CAMBIO_DE_FECHA", motivo: "Cliente pidió", nuevaFecha: "2026-10-30", idempotencyKey: k }).success).toBe(true);
    expect(cierreParada.safeParse({ resultado: "ENTREGADO", receptor: "Luis" }).success).toBe(false); // sin clave de reintento
  });

  it("lee coordenadas copiadas desde Google Maps", () => {
    expect(leerCoordenadas("-33.4489, -70.6693")).toEqual({ lat: -33.4489, lng: -70.6693 });
    expect(leerCoordenadas("Santiago")).toBeNull();
  });

  it("programar el pedido de una cotización de empresa exige fecha válida; teléfono y dirección son opcionales", () => {
    expect(programarPedidoEmpresa.safeParse({ fecha: "2027-01-08" }).success).toBe(true);
    expect(programarPedidoEmpresa.safeParse({ fecha: "2027-01-08", telefono: "+56 9 4444 5555", direccion: "Moneda 900, piso 3" }).success).toBe(true);
    expect(programarPedidoEmpresa.safeParse({}).success).toBe(false);
    expect(programarPedidoEmpresa.safeParse({ fecha: "2027-02-30" }).success).toBe(false);
    expect(programarPedidoEmpresa.safeParse({ fecha: "2027-01-08", direccion: "x".repeat(201) }).success).toBe(false);
    expect(programarPedidoEmpresa.safeParse({ fecha: "2027-01-08", origen: "vendedor" }).success).toBe(false);
  });

  it("valida la configuración operativa (horarios coherentes, punto de salida en la RM)", () => {
    const base = {
      horarioReparto: { "1": { inicio: "08:30", fin: "17:30" }, "6": { inicio: "09:00", fin: "14:00" } },
      horarioAtencion: {}, anticipacionHoras: 24, anticipacionCambioHoras: 0, calendarioConfirmado: true, pedidoMinimoEmpresas: 10,
      domicilio: { habilitado: true, mediosPago: [], despacharConPagoPendiente: true, montoMinimoNeto: 0, unidadesMinimas: 0, maxUnidadesPorPedido: 100, capacidadDiariaUnidades: null, maxPendientesPorTelefono: 3, diasReservaMax: 30, depositoDireccion: null, depositoLat: null, depositoLng: null, regresarAlDeposito: true },
    };
    expect(configuracionOperacion.safeParse(base).success).toBe(true);
    expect(configuracionOperacion.safeParse({ ...base, anticipacionCambioHoras: 0 }).success).toBe(true);
    expect(configuracionOperacion.safeParse({ ...base, anticipacionCambioHoras: 169 }).success).toBe(false);
    expect(configuracionOperacion.safeParse({ ...base, anticipacionCambioHoras: -1 }).success).toBe(false);
    expect(configuracionOperacion.safeParse({ ...base, horarioReparto: { "1": { inicio: "17:30", fin: "08:30" } } }).success).toBe(false);
    expect(configuracionOperacion.safeParse({ ...base, horarioReparto: {} }).success).toBe(false);
    expect(configuracionOperacion.safeParse({ ...base, horarioReparto: { "8": { inicio: "09:00", fin: "10:00" } } }).success).toBe(false);
    expect(configuracionOperacion.safeParse({ ...base, horarioAtencion: { "6": { inicio: "09:00", fin: "1200" } } }).success).toBe(false);
    expect(configuracionOperacion.safeParse({ ...base, domicilio: { ...base.domicilio, depositoLat: -20, depositoLng: -70 } }).success).toBe(false);
  });
});

describe("destino al ingresar según rol", () => {
  it("propietario → portal, repartidor → reparto, cliente → cuenta (sin redirecciones a áreas ajenas)", () => {
    expect(destinoPorRol({ esPropietario: true, esRepartidor: false }, null)).toBe("/portal");
    expect(destinoPorRol({ esPropietario: false, esRepartidor: true }, null)).toBe("/reparto");
    expect(destinoPorRol({ esPropietario: false, esRepartidor: true }, "/portal/pedidos")).toBe("/reparto");
    expect(destinoPorRol({ esPropietario: false, esRepartidor: false }, "/reparto/x")).toBe("/cuenta");
    expect(destinoPorRol({ esPropietario: false, esRepartidor: false }, "//malicioso.com")).toBe("/cuenta");
  });
});
