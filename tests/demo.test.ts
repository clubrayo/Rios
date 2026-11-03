import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { COBERTURAS_DEMO, EMPRESA_DEMO, FERIADOS_CHILE, HORARIO_ATENCION, HORARIO_REPARTO, PRECIOS_HOGAR, PRODUCTOS_DEMO, REGLAS_DEMO } from "@/lib/datos/demo";
import { validarRut } from "@/lib/chile/rut";
import { COMUNAS_REPARTO } from "@/lib/chile/comunas";
import { categoriasConPrecioDemo } from "@/lib/datos/publico";

/** Los datos DEMO del sitio deben coincidir con supabase/seed.sql para que el paso a la base no cambie precios ni reglas. */
const seed = readFileSync(new URL("../supabase/seed.sql", import.meta.url), "utf8");

describe("datos DEMO coherentes con supabase/seed.sql", () => {
  it("mismos productos, precios y marca de demostración", () => {
    const re = /\('([A-Z0-9-]+)',\s*'([^']+)',\s*'(bidon|dispensador|accesorio)',\s*'[^']*',\s*(\d+),\s*(true|false),\s*(true|false)/g;
    const enSeed = [...seed.matchAll(re)].map((m) => ({ sku: m[1], nombre: m[2], categoria: m[3], precio: Number(m[4]), demo: m[5] === "true" }));
    expect(enSeed).toHaveLength(6);
    expect(PRODUCTOS_DEMO.map((p) => ({ sku: p.sku, nombre: p.nombre, categoria: p.categoria, precio: p.precioNeto, demo: p.esPrecioDemo }))).toEqual(enSeed);
  });

  it("mismas 52 comunas registradas; las 36 con reparto tienen cobertura y despacho gratis", () => {
    const enSeed = [...seed.matchAll(/\('([^']+)',0,(true|false)\)/g)].map((m) => ({ comuna: m[1]!, activa: m[2] === "true" }));
    expect(enSeed).toHaveLength(52);
    const orden = (a: { comuna: string }, b: { comuna: string }) => a.comuna.localeCompare(b.comuna);
    expect(COBERTURAS_DEMO.map((c) => ({ comuna: c.comuna, activa: c.activa })).sort(orden)).toEqual([...enSeed].sort(orden));
    expect(COBERTURAS_DEMO.every((c) => c.costoDespachoNeto === 0)).toBe(true);
    const activas = COBERTURAS_DEMO.filter((c) => c.activa).map((c) => c.comuna).sort();
    expect(activas).toEqual([...COMUNAS_REPARTO].sort());
    expect(activas).toHaveLength(36);
    expect(activas).toEqual(expect.arrayContaining(["Buin", "María Pinto", "Peñaflor", "Padre Hurtado", "Lampa", "Colina"]));
    expect(activas).not.toEqual(expect.arrayContaining(["Talagante"]));
    for (const fuera of ["Talagante", "Paine", "Melipilla", "El Bosque", "La Pintana", "San Joaquín", "Tiltil"]) expect(activas).not.toContain(fuera);
  });

  it("la migración de cobertura usa exactamente la misma lista", () => {
    const mig = readFileSync(new URL("../supabase/migrations/20261026000001_cobertura_reparto.sql", import.meta.url), "utf8");
    const bloque = mig.slice(mig.indexOf("array["), mig.indexOf("];"));
    const enMig = [...bloque.matchAll(/'([^']+)'/g)].map((m) => m[1]).sort();
    expect(enMig).toEqual([...COMUNAS_REPARTO].sort());
  });

  it("mismo horario L-V 08:30-17:30 (sin sábado) que la semilla y la migración", () => {
    const mig = readFileSync(new URL("../supabase/migrations/20261103000002_horario_lunes_viernes.sql", import.meta.url), "utf8");
    expect(REGLAS_DEMO.horarioEntrega).toEqual(HORARIO_REPARTO);
    expect(Object.keys(HORARIO_REPARTO)).toEqual(["1", "2", "3", "4", "5"]);
    expect(HORARIO_ATENCION).toEqual(HORARIO_REPARTO);
    for (const texto of [seed, mig]) {
      expect(texto).toContain(`'${JSON.stringify(HORARIO_REPARTO).replaceAll('","', '","')}'`.replace(/\s/g, ""));
      expect(texto).toContain(`'${JSON.stringify(HORARIO_ATENCION)}'`);
    }
  });

  it("los feriados del modo DEMO son los mismos que carga la migración", () => {
    const mig = readFileSync(new URL("../supabase/migrations/20261026000002_datos_comerciales_hogar.sql", import.meta.url), "utf8");
    const enMig = [...mig.matchAll(/\('(\d{4}-\d{2}-\d{2})', 'Feriado/g)].map((m) => m[1]);
    expect(FERIADOS_CHILE).toEqual(enMig);
    expect(REGLAS_DEMO.fechasSinEntrega).toEqual(FERIADOS_CHILE);
  });

  it("mismas reglas comerciales informadas por la empresa", () => {
    expect(seed).toContain(`'${EMPRESA_DEMO.rut}'`);
    expect(validarRut(EMPRESA_DEMO.rut)).toBe(true);
    expect(REGLAS_DEMO).toMatchObject({
      tasaIva: 0.19,
      vigenciaDias: 15,
      anticipacionHoras: 24,
      horaInicioEntrega: 8,
      horaFinEntrega: 18,
      diasEntrega: [1, 2, 3, 4, 5],
      pedidoMinimoUnidades: 10,
      plazoCreditoDias: 30,
      mediosPago: ["transferencia", "efectivo"],
    });
  });

  it("bidones con precio real; dispensadores siguen como demostración", () => {
    const precio = (id: string) => PRODUCTOS_DEMO.find((p) => p.id === id);
    expect(precio("bid-20")).toMatchObject({ precioNeto: 2500, esPrecioDemo: false });
    expect(precio("bid-10")).toMatchObject({ precioNeto: 1600, esPrecioDemo: false });
    // Precios a domicilio (finales) y envases iguales a la semilla
    for (const [sku, v] of Object.entries(PRECIOS_HOGAR)) {
      expect(seed).toContain(`retornable = true, precio_envase_neto = ${v.envaseNetoEmpresa}, precio_domicilio = ${v.precioFinal}, precio_envase_domicilio = ${v.envaseFinal} where sku = '${sku}'`);
    }
    expect(PRECIOS_HOGAR["BID-20"]!.precioFinal + PRECIOS_HOGAR["BID-20"]!.envaseFinal).toBe(5100);
    expect(PRECIOS_HOGAR["BID-10"]!.precioFinal + PRECIOS_HOGAR["BID-10"]!.envaseFinal).toBe(3700);
    expect(PRODUCTOS_DEMO.filter((p) => p.categoria === "dispensador").every((p) => p.esPrecioDemo)).toBe(true);
  });

  it("los avisos nombran solo las categorías con precio de demostración", () => {
    expect(categoriasConPrecioDemo(PRODUCTOS_DEMO)).toBe("los dispensadores");
    expect(categoriasConPrecioDemo(PRODUCTOS_DEMO.map((p) => ({ ...p, esPrecioDemo: false })))).toBeNull();
    expect(categoriasConPrecioDemo(PRODUCTOS_DEMO.map((p) => ({ ...p, esPrecioDemo: true })))).toBe("los bidones y los dispensadores");
  });
});
