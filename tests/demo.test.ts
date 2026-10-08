import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { COBERTURAS_DEMO, EMPRESA_DEMO, PRODUCTOS_DEMO, REGLAS_DEMO } from "@/lib/datos/demo";
import { validarRut } from "@/lib/chile/rut";

/** Los datos DEMO del sitio deben coincidir con supabase/seed.sql para que el paso a la base no cambie precios ni reglas. */
const seed = readFileSync(new URL("../supabase/seed.sql", import.meta.url), "utf8");

describe("datos DEMO coherentes con supabase/seed.sql", () => {
  it("mismos productos, precios y marca de demostración", () => {
    const re = /\('([A-Z0-9-]+)',\s*'([^']+)',\s*'(bidon|dispensador|accesorio)',\s*'[^']*',\s*(\d+),\s*(true|false),\s*(true|false)/g;
    const enSeed = [...seed.matchAll(re)].map((m) => ({ sku: m[1], nombre: m[2], categoria: m[3], precio: Number(m[4]), demo: m[5] === "true" }));
    expect(enSeed).toHaveLength(6);
    expect(PRODUCTOS_DEMO.map((p) => ({ sku: p.sku, nombre: p.nombre, categoria: p.categoria, precio: p.precioNeto, demo: p.esPrecioDemo }))).toEqual(enSeed);
  });

  it("mismas 52 comunas con despacho gratis", () => {
    const enSeed = [...seed.matchAll(/\('([^']+)',0\)/g)].map((m) => m[1]).sort();
    expect(enSeed).toHaveLength(52);
    expect(COBERTURAS_DEMO.map((c) => c.comuna).sort()).toEqual(enSeed);
    expect(COBERTURAS_DEMO.every((c) => c.costoDespachoNeto === 0 && c.activa)).toBe(true);
  });

  it("mismas reglas comerciales informadas por la empresa", () => {
    expect(seed).toContain(`'${EMPRESA_DEMO.rut}'`);
    expect(validarRut(EMPRESA_DEMO.rut)).toBe(true);
    expect(REGLAS_DEMO).toMatchObject({
      tasaIva: 0.19,
      vigenciaDias: 15,
      anticipacionHoras: 24,
      horaInicioEntrega: 8,
      horaFinEntrega: 17,
      plazoCreditoDias: 30,
      mediosPago: ["transferencia", "efectivo"],
    });
  });

  it("todos los precios están marcados como demostración", () => {
    expect(PRODUCTOS_DEMO.every((p) => p.esPrecioDemo)).toBe(true);
  });
});
