/**
 * Fuente de datos DEMO: funciona sin base de datos ni credenciales.
 *
 * - Datos de la empresa, formatos, cobertura, IVA, vigencia, anticipación,
 *   horario y medios de pago: REALES, entregados por la empresa (07-10-2026).
 * - Precios de bidones 20 L y 10 L: REALES (informados el 08-10-2026).
 * - Precios de dispensadores: DEMOSTRACIÓN (esPrecioDemo = true). No son precios vigentes.
 * - Días de reparto lunes a viernes: DEMOSTRACIÓN, por confirmar.
 *
 * Debe mantenerse igual a supabase/seed.sql (lo verifica tests/demo.test.ts).
 */
import { COMUNAS_RM } from "../chile/comunas";
import type { Cobertura, ReglasComerciales, TramoDescuento } from "../pricing/types";
import type { DatosEmpresa, FuenteDatos, ProductoCatalogo } from "./tipos";

export const EMPRESA_DEMO: DatosEmpresa = {
  razonSocial: "AGUA PURIFICADA RIOS DE MANANTIALES SPA",
  nombreFantasia: "Ríos de Manantiales",
  rut: "77169576-0",
  giro: "Comercialización de agua purificada envasada",
  direccion: "Manantiales 6083",
  comuna: "Quinta Normal, Santiago",
  telefono: "+56985006457",
  whatsapp: "56985006457",
  correosVentas: ["ventas1@riosdemanantiales.cl", "ventas2@riosdemanantiales.cl"],
  sitioWeb: "https://riosdemanantiales.cl",
};

export const REGLAS_DEMO: ReglasComerciales = {
  tasaIva: 0.19,
  vigenciaDias: 15,
  anticipacionHoras: 24,
  horaInicioEntrega: 8,
  horaFinEntrega: 17,
  diasEntrega: [1, 2, 3, 4, 5],
  fechasSinEntrega: [],
  pedidoMinimoNeto: 0,
  pedidoMinimoUnidades: 0,
  cantidadMaximaAutonomaPorLinea: 500,
  montoMaximoAutonomoNeto: 3_000_000,
  mediosPago: ["transferencia", "efectivo"],
  plazoCreditoDias: 30,
  permitirPreciosDemo: true,
  zonaHoraria: "America/Santiago",
};

const p = (
  id: string,
  sku: string,
  nombre: string,
  categoria: ProductoCatalogo["categoria"],
  precioNeto: number,
  descripcion: string,
  usoSugerido: string,
  esPrecioDemo = true,
): ProductoCatalogo => ({
  id,
  sku,
  nombre,
  categoria,
  precioNeto,
  esPrecioDemo,
  activo: true,
  controlaStock: false,
  stockDisponible: 0,
  descripcion,
  usoSugerido,
});

export const PRODUCTOS_DEMO: ProductoCatalogo[] = [
  // Precios reales informados por la empresa el 08-10-2026 (neto, + IVA).
  p("bid-20", "BID-20", "Bidón 20 litros", "bidon", 2650,
    "Agua purificada en bidón de 20 L.", "Oficinas, salas de espera y equipos de trabajo.", false),
  p("bid-10", "BID-10", "Bidón 10 litros", "bidon", 1900,
    "Agua purificada en bidón de 10 L, más fácil de levantar y cambiar.", "Espacios pequeños o donde se prefiere un formato liviano.", false),
  // Precios de DEMOSTRACIÓN, pendientes de confirmar.
  p("dis-sob", "DIS-SOB", "Dispensador de sobremesa", "dispensador", 25000,
    "Dispensador para mesón o escritorio.", "Recepciones, cocinas y oficinas con poco espacio."),
  p("dis-ped-co", "DIS-PED-CO", "Dispensador pedestal con compresor", "dispensador", 120000,
    "Dispensador de pie con enfriamiento por compresor.", "Lugares con alto consumo de agua fría."),
  p("dis-ped-tv", "DIS-PED-TV", "Dispensador pedestal termo ventilador", "dispensador", 85000,
    "Dispensador de pie con sistema termo ventilador.", "Oficinas con consumo moderado."),
  p("dis-usb", "DIS-USB", "Dispensador portátil USB", "dispensador", 8000,
    "Bomba portátil recargable por USB que se instala sobre el bidón.", "Puntos sin enchufe cercano o uso ocasional."),
];

export const COBERTURAS_DEMO: Cobertura[] = COMUNAS_RM.map((comuna) => ({
  comuna,
  costoDespachoNeto: 0,
  activa: true,
}));

export const TRAMOS_DEMO: TramoDescuento[] = [];

export const fuenteDemo: FuenteDatos = {
  modo: "demo",
  empresa: async () => EMPRESA_DEMO,
  reglas: async () => structuredClone(REGLAS_DEMO),
  productos: async () => structuredClone(PRODUCTOS_DEMO),
  tramos: async () => structuredClone(TRAMOS_DEMO),
  coberturas: async () => structuredClone(COBERTURAS_DEMO),
};
