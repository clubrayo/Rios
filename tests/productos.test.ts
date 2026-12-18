import { describe, expect, it } from "vitest";
import {
  esquemaActualizarProducto, esquemaCategoria, esquemaCrearProducto, esquemaProducto, filtrarProductos, finalDesdeNeto,
  leerFiltrosProductos, netoDesdeFinal, textoDisponibilidad, type ProductoAdmin,
} from "@/lib/productos/esquema";
import { cotizar } from "@/lib/pricing/engine";
import { cuentaParaMinimo, disponibleEmpresas } from "@/lib/pricing/types";
import { agruparPorCategoria, catalogoPublico } from "@/lib/datos/publico";
import { calcularPedido, type ContextoCalculo } from "@/lib/domicilio/calculo";
import { aRpcPedido, esquemaPedidoDomicilio } from "@/lib/domicilio/esquema";
import { CONFIG_DOMICILIO_DEMO } from "@/lib/domicilio/servicio";
import { fuenteDemo } from "@/lib/datos/demo";
import type { ProductoDomicilio } from "@/lib/domicilio/tipos";
import { ctx, productos } from "./fixtures";

const producto = (extra: Record<string, unknown> = {}) => ({
  sku: "bot-500", nombre: "Botella 500 ml", descripcion: null, presentacion: "500 ml", categoria: "accesorio",
  ventaEmpresas: false, ventaDomicilio: false, precioNeto: 700, esPrecioDemo: false, precioDomicilio: 900,
  retornable: false, precioEnvaseNeto: null, precioEnvaseDomicilio: null, unidadesCarga: 0.05,
  controlaStock: false, stockDisponible: 0, ...extra,
});

describe("formulario de producto", () => {
  it("acepta un producto válido y normaliza el código a mayúsculas", () => {
    const v = esquemaProducto.parse(producto());
    expect(v.sku).toBe("BOT-500");
  });

  it("rechaza valores inválidos", () => {
    const mal = (x: Record<string, unknown>) => esquemaProducto.safeParse(producto(x)).success;
    expect(mal({ sku: "MAL CODIGO" })).toBe(false);
    expect(mal({ sku: "X" })).toBe(false);
    expect(mal({ nombre: "A" })).toBe(false);
    expect(mal({ precioNeto: -1 })).toBe(false);
    expect(mal({ precioDomicilio: 10.5 })).toBe(false);
    expect(mal({ precioNeto: 10_000_001 })).toBe(false);
    expect(mal({ unidadesCarga: 0 })).toBe(false);
    expect(mal({ unidadesCarga: 0.005 })).toBe(false);
    expect(mal({ stockDisponible: -3 })).toBe(false);
    expect(mal({ categoria: "Con Mayúsculas" })).toBe(false);
  });

  it("aplica las reglas de envase y de canal empresas", () => {
    expect(esquemaProducto.safeParse(producto({ precioEnvaseNeto: 100 })).success).toBe(false); // no retornable
    expect(esquemaProducto.safeParse(producto({ retornable: true, precioEnvaseNeto: 100 })).success).toBe(true);
    expect(esquemaProducto.safeParse(producto({ ventaEmpresas: true, precioNeto: null })).success).toBe(false);
    expect(esquemaProducto.safeParse(producto({ ventaDomicilio: true, precioDomicilio: null })).success).toBe(true); // "por confirmar"
  });

  it("no admite campos que no corresponden (montos calculados, estado, usuario)", () => {
    expect(esquemaProducto.safeParse(producto({ total: 1 })).success).toBe(false);
    expect(esquemaProducto.safeParse(producto({ activo: false })).success).toBe(false);
    expect(esquemaProducto.safeParse(producto({ cambiadoPor: "x" })).success).toBe(false);
  });

  it("crear exige clave (reintentos) y modificar exige la versión vista", () => {
    expect(esquemaCrearProducto.safeParse({ producto: producto(), clave: "6f1c2b8e-1d2a-4c3b-9e8f-0a1b2c3d4e5f" }).success).toBe(true);
    expect(esquemaCrearProducto.safeParse({ producto: producto() }).success).toBe(false);
    expect(esquemaActualizarProducto.safeParse({ producto: producto(), version: "2026-12-18T03:00:00.123456+00:00" }).success).toBe(true);
    expect(esquemaActualizarProducto.safeParse({ producto: producto() }).success).toBe(false);
  });

  it("categorías: código en minúsculas y nombre obligatorio", () => {
    expect(esquemaCategoria.parse({ codigo: "Botellas", nombre: "Botellas", cuentaMinimo: false, activa: true, orden: 5 }).codigo).toBe("botellas");
    expect(esquemaCategoria.safeParse({ codigo: "con espacio", nombre: "X1", cuentaMinimo: false, activa: true, orden: 0 }).success).toBe(false);
  });
});

describe("precios por canal", () => {
  it("domicilio: precio final con IVA incluido → neto redondeado al peso (igual que la base)", () => {
    expect(netoDesdeFinal(2500, 0.19)).toBe(2101);
    expect(netoDesdeFinal(1600, 0.19)).toBe(1345);
  });
  it("empresas: neto + IVA", () => {
    expect(finalDesdeNeto(2500, 0.19)).toBe(2975);
  });
});

describe("búsqueda y filtros del catálogo", () => {
  const p = (sku: string, nombre: string, extra: Partial<ProductoAdmin> = {}) =>
    ({ sku, nombre, presentacion: null, categoria: "bidon", activo: true, ventaEmpresas: true, ventaDomicilio: true, ...extra });
  const lista = [
    p("BID-20", "Bidón 20 litros", { presentacion: "20 L" }),
    p("DIS-SOB", "Dispensador de sobremesa", { categoria: "dispensador", ventaDomicilio: false }),
    p("BOT-500", "Botella", { categoria: "accesorio", ventaEmpresas: false, ventaDomicilio: false }),
    p("VIEJO-1", "Producto retirado", { activo: false }),
  ];
  it("busca por nombre (sin tildes) o código", () => {
    expect(filtrarProductos(lista, leerFiltrosProductos({ q: "bidon" })).map((x) => x.sku)).toEqual(["BID-20"]);
    expect(filtrarProductos(lista, leerFiltrosProductos({ q: "dis-sob" })).map((x) => x.sku)).toEqual(["DIS-SOB"]);
    expect(filtrarProductos(lista, leerFiltrosProductos({ q: "20 l" })).map((x) => x.sku)).toEqual(["BID-20"]);
  });
  it("filtra por categoría, estado y canal", () => {
    expect(filtrarProductos(lista, leerFiltrosProductos({ categoria: "dispensador" })).map((x) => x.sku)).toEqual(["DIS-SOB"]);
    expect(filtrarProductos(lista, leerFiltrosProductos({ estado: "deshabilitados" })).map((x) => x.sku)).toEqual(["VIEJO-1"]);
    expect(filtrarProductos(lista, leerFiltrosProductos({ canal: "domicilio" })).map((x) => x.sku)).toEqual(["BID-20", "VIEJO-1"]);
    expect(filtrarProductos(lista, leerFiltrosProductos({ canal: "sin_canal" })).map((x) => x.sku)).toEqual(["BOT-500"]);
  });
  it("ignora filtros manipulados", () => {
    const f = leerFiltrosProductos({ categoria: "x'; drop", estado: "borrados", canal: "todo", q: "a".repeat(200) });
    expect(f).toEqual({ q: "a".repeat(80), categoria: null, estado: "todos", canal: "todos" });
  });
  it("describe la disponibilidad: deshabilitado manda sobre los canales", () => {
    expect(textoDisponibilidad({ activo: false, ventaEmpresas: true, ventaDomicilio: true })).toMatch(/^Deshabilitado/);
    expect(textoDisponibilidad({ activo: true, ventaEmpresas: false, ventaDomicilio: false })).toMatch(/sin canal/);
    expect(textoDisponibilidad({ activo: true, ventaEmpresas: true, ventaDomicilio: false })).toBe("Solo empresas");
  });
});

describe("disponibilidad por canal en empresas (motor de cotizaciones)", () => {
  const sol = { comuna: "Quinta Normal", lineas: [{ productoId: "b20", cantidad: 10 }], frecuencia: "puntual" as const, clienteConCreditoAutorizado: false };
  it("un producto no publicado para empresas no se puede cotizar", () => {
    const sinCanal = productos.map((p) => (p.id === "b20" ? { ...p, ventaEmpresas: false } : p));
    const r = cotizar(sol, ctx({ productos: sinCanal }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errores.map((e) => e.codigo)).toContain("PRODUCTO_INACTIVO");
  });
  it("un producto nuevo publicado para empresas se cotiza con su precio del catálogo (calculado en el servidor)", () => {
    const nuevo = { id: "bot-500", sku: "BOT-500", nombre: "Botella", categoria: "accesorio", precioNeto: 700, esPrecioDemo: false, activo: true, controlaStock: false, stockDisponible: 0, ventaEmpresas: true, presentacion: "500 ml" };
    const r = cotizar({ ...sol, lineas: [{ productoId: "b20", cantidad: 10 }, { productoId: "bot-500", cantidad: 12 }] }, ctx({ productos: [...productos, nuevo] }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const l = r.cotizacion.lineas.find((x) => x.productoId === "bot-500")!;
    expect(l.precioUnitarioNeto).toBe(700);
    expect(l.totalLineaNeto).toBe(8400);
    expect(l.presentacion).toBe("500 ml");
    expect(r.cotizacion.subtotalNeto).toBe(25_000 + 8_400);
  });
  it("una categoría marcada cuenta para el mínimo de bidones", () => {
    const botellon = { id: "bot-12", sku: "BOT-12", nombre: "Botellón 12 L", categoria: "botellones", precioNeto: 2000, esPrecioDemo: false, activo: true, controlaStock: false, stockDisponible: 0 };
    const pocos = { ...sol, lineas: [{ productoId: "b20", cantidad: 5 }, { productoId: "bot-12", cantidad: 5 }] };
    const conMinimo = (cuentaMinimo: boolean) => {
      const c = ctx({ productos: [...productos, { ...botellon, cuentaMinimo }] });
      return { ...c, reglas: { ...c.reglas, pedidoMinimoUnidades: 10 } }; // empresas: 10 bidones (regla real)
    };
    expect(cotizar(pocos, conMinimo(true)).ok).toBe(true); // 5 + 5 = 10
    expect(cotizar(pocos, conMinimo(false)).ok).toBe(false); // solo 5 bidones
  });
  it("datos anteriores sin los campos nuevos se comportan como antes", () => {
    expect(disponibleEmpresas({ activo: true })).toBe(true);
    expect(disponibleEmpresas({ activo: false, ventaEmpresas: true })).toBe(false);
    expect(cuentaParaMinimo({ categoria: "bidon" })).toBe(true);
    expect(cuentaParaMinimo({ categoria: "dispensador" })).toBe(false);
  });
});

describe("catálogo público y agrupación", () => {
  it("el cotizador público solo recibe productos habilitados para empresas", async () => {
    const fuente = { ...fuenteDemo, productos: async () => [...(await fuenteDemo.productos()), { ...(await fuenteDemo.productos())[0]!, id: "solo-dom", sku: "SOLO-DOM", ventaEmpresas: false }] };
    const c = await catalogoPublico(fuente);
    expect(c.productos.some((p) => p.id === "solo-dom")).toBe(false);
    expect(c.productos.some((p) => p.id === "bid-20")).toBe(true);
  });
  it("agrupa por categoría con bidones primero y categorías nuevas con su nombre", () => {
    const g = agruparPorCategoria([
      { categoria: "dispensador", categoriaNombre: "Dispensadores" },
      { categoria: "botellas", categoriaNombre: "Botellas" },
      { categoria: "bidon", categoriaNombre: "Bidones" },
    ]);
    expect(g.map((x) => x.titulo)).toEqual(["Bidones", "Dispensadores", "Botellas"]);
  });
});

describe("domicilio: producto nuevo, mínimo por categoría y total mostrado", () => {
  const prod = (sku: string, precio: number | null, extra: Partial<ProductoDomicilio> = {}): ProductoDomicilio => ({
    id: sku.toLowerCase(), sku, nombre: sku, categoria: "bidon", descripcion: "", precioFinal: precio,
    activo: true, ventaDomicilio: true, retornable: false, precioEnvaseFinal: null, unidadesCarga: 1, ...extra,
  });
  const c = (productos: ProductoDomicilio[]): ContextoCalculo => ({
    productos, coberturas: [{ comuna: "Quinta Normal", costoDespachoNeto: 0, activa: true }], config: CONFIG_DOMICILIO_DEMO, tasaIva: 0.19,
  } as ContextoCalculo);
  it("un producto nuevo de otra categoría suma o no al mínimo según su categoría", () => {
    const lineas = [{ productoId: "bid-20", cantidad: 2 }, { productoId: "bot-12", cantidad: 2 }];
    expect(calcularPedido(lineas, "Quinta Normal", c([prod("BID-20", 2500), prod("BOT-12", 1800, { categoria: "botellones", cuentaMinimo: true })])).ok).toBe(true);
    expect(calcularPedido(lineas, "Quinta Normal", c([prod("BID-20", 2500), prod("BOT-12", 1800, { categoria: "botellones", cuentaMinimo: false })])).ok).toBe(false);
  });
  it("un producto sin canal domicilio no se puede pedir", () => {
    const r = calcularPedido([{ productoId: "bid-20", cantidad: 4 }], "Quinta Normal", c([prod("BID-20", 2500, { ventaDomicilio: false })]));
    expect(r.ok).toBe(false);
  });
  it("el total mostrado viaja a la base para comparar; no se aceptan montos negativos ni decimales", () => {
    const base = {
      idempotencyKey: "6f1c2b8e-1d2a-4c3b-9e8f-0a1b2c3d4e5f", solicitanteNombre: "Ana Pérez", solicitanteTelefono: "9 1234 5678",
      mismoReceptor: true, direccion: "Av. Siempre Viva 742", comuna: "Quinta Normal", fechaEntrega: "2027-01-08",
      medioPago: "transferencia", lineas: [{ productoId: "bid-20", cantidad: 4 }], aceptaContacto: true,
    };
    expect(aRpcPedido(esquemaPedidoDomicilio.parse({ ...base, totalMostrado: 10000 }))).toMatchObject({ totalMostrado: 10000 });
    expect(aRpcPedido(esquemaPedidoDomicilio.parse(base))).not.toHaveProperty("totalMostrado");
    expect(esquemaPedidoDomicilio.safeParse({ ...base, totalMostrado: -1 }).success).toBe(false);
    expect(esquemaPedidoDomicilio.safeParse({ ...base, totalMostrado: 10.5 }).success).toBe(false);
    // Los precios nunca viajan desde el navegador: una línea con precio se ignora.
    const conPrecio = aRpcPedido(esquemaPedidoDomicilio.parse({ ...base, lineas: [{ productoId: "bid-20", cantidad: 4, precio: 1 }] }));
    expect(JSON.stringify(conPrecio.lineas)).not.toContain("precio");
  });
});
