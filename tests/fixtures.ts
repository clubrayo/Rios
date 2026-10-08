import type { ContextoCotizacion, Producto, ReglasComerciales } from "@/lib/pricing/types";
import { COMUNAS_RM } from "@/lib/chile/comunas";

/** Precios de PRUEBA. No son los precios reales de la empresa. */
export const productos: Producto[] = [
  { id: "b20", sku: "BID-20", nombre: "Bidón 20 L", categoria: "bidon", precioNeto: 2500, esPrecioDemo: false, activo: true, controlaStock: false, stockDisponible: 0 },
  { id: "b10", sku: "BID-10", nombre: "Bidón 10 L", categoria: "bidon", precioNeto: 1500, esPrecioDemo: false, activo: true, controlaStock: false, stockDisponible: 0 },
  { id: "dsm", sku: "DIS-SOB", nombre: "Dispensador de sobremesa", categoria: "dispensador", precioNeto: 30000, esPrecioDemo: false, activo: true, controlaStock: true, stockDisponible: 5 },
  { id: "dusb", sku: "DIS-USB", nombre: "Dispensador portátil USB", categoria: "dispensador", precioNeto: 9990, esPrecioDemo: true, activo: true, controlaStock: false, stockDisponible: 0 },
  { id: "old", sku: "OLD", nombre: "Producto descontinuado", categoria: "accesorio", precioNeto: 1000, esPrecioDemo: false, activo: false, controlaStock: false, stockDisponible: 0 },
  { id: "nop", sku: "NOP", nombre: "Producto sin precio", categoria: "accesorio", precioNeto: null, esPrecioDemo: false, activo: true, controlaStock: false, stockDisponible: 0 },
];

export const reglas: ReglasComerciales = {
  tasaIva: 0.19,
  vigenciaDias: 15,
  anticipacionHoras: 24,
  horaInicioEntrega: 8,
  horaFinEntrega: 17,
  diasEntrega: [1, 2, 3, 4, 5],
  fechasSinEntrega: ["2026-10-12"], // feriado de prueba
  pedidoMinimoNeto: 0,
  pedidoMinimoUnidades: 0,
  cantidadMaximaAutonomaPorLinea: 500,
  montoMaximoAutonomoNeto: 5_000_000,
  mediosPago: ["transferencia", "efectivo"],
  plazoCreditoDias: 30,
  permitirPreciosDemo: true,
  zonaHoraria: "America/Santiago",
};

/** Miércoles 7 de octubre de 2026, 10:00 en Santiago (UTC-3). */
export const AHORA = new Date("2026-10-07T13:00:00Z");

export function ctx(over: Partial<ContextoCotizacion> = {}): ContextoCotizacion {
  return {
    productos,
    tramos: [],
    coberturas: COMUNAS_RM.map((comuna) => ({ comuna, costoDespachoNeto: 0, activa: true })),
    reglas,
    ahora: AHORA,
    ...over,
  };
}
