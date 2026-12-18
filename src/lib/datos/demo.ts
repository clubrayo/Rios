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
import { COMUNAS_REPARTO, COMUNAS_RM } from "../chile/comunas";
import type { HorarioSemana } from "../chile/horario-semana";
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

/** Horario REAL (03-11-2026): atención y reparto de lunes a viernes de 08:30 a 17:30; sin sábados, domingos ni feriados. */
const LV = { inicio: "08:30", fin: "17:30" };
export const HORARIO_REPARTO: HorarioSemana = { "1": LV, "2": LV, "3": LV, "4": LV, "5": LV };
export const HORARIO_ATENCION: HorarioSemana = { "1": LV, "2": LV, "3": LV, "4": LV, "5": LV };

/** Feriados nacionales cargados en la base (migración 20261026000002). Con base de datos manda la tabla fechas_sin_entrega. */
export const FERIADOS_CHILE = [
  "2026-10-31", "2026-11-01", "2026-12-08", "2026-12-25", "2027-01-01", "2027-03-26", "2027-03-27", "2027-05-01",
  "2027-05-21", "2027-06-21", "2027-06-28", "2027-07-16", "2027-08-15", "2027-09-17", "2027-09-18", "2027-09-19",
  "2027-10-11", "2027-10-31", "2027-11-01", "2027-12-08", "2027-12-25",
];

/**
 * Precios a domicilio (FINALES, IVA incluido) y envases, informados el 26-10-2026.
 * El envase es retornable: recambio obligatorio o compra de envase nuevo, sin garantía.
 */
export const PRECIOS_HOGAR: Record<string, { precioFinal: number; envaseFinal: number; envaseNetoEmpresa: number }> = {
  "BID-20": { precioFinal: 2500, envaseFinal: 2600, envaseNetoEmpresa: 2500 },
  "BID-10": { precioFinal: 1600, envaseFinal: 2100, envaseNetoEmpresa: 2100 },
};

export const REGLAS_DEMO: ReglasComerciales = {
  tasaIva: 0.19,
  vigenciaDias: 15,
  anticipacionHoras: 24,
  // Horario REAL (03-11-2026): L-V 08:30-17:30, sin sábados. Las horas enteras son referencia general.
  horaInicioEntrega: 8,
  horaFinEntrega: 18,
  horarioEntrega: HORARIO_REPARTO,
  diasEntrega: [1, 2, 3, 4, 5],
  fechasSinEntrega: FERIADOS_CHILE,
  pedidoMinimoNeto: 0,
  pedidoMinimoUnidades: 10, // empresas: 10 bidones de cualquier formato (real)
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
  ventaEmpresas: true,
  cuentaMinimo: categoria === "bidon",
  categoriaNombre: categoria === "bidon" ? "Bidones" : categoria === "dispensador" ? "Dispensadores" : "Accesorios",
  presentacion: sku === "BID-20" ? "20 L" : sku === "BID-10" ? "10 L" : null,
  descripcion,
  usoSugerido,
});

export const PRODUCTOS_DEMO: ProductoCatalogo[] = [
  // Precios reales para empresas informados el 26-10-2026 (neto, + IVA).
  p("bid-20", "BID-20", "Bidón 20 litros", "bidon", 2500,
    "Agua purificada en bidón de 20 L.", "Oficinas, salas de espera y equipos de trabajo.", false),
  p("bid-10", "BID-10", "Bidón 10 litros", "bidon", 1600,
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

// Las 52 comunas quedan registradas; solo las de reparto (informadas el 26-10-2026) tienen cobertura.
export const COBERTURAS_DEMO: Cobertura[] = COMUNAS_RM.map((comuna) => ({
  comuna,
  costoDespachoNeto: 0,
  activa: COMUNAS_REPARTO.includes(comuna),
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
