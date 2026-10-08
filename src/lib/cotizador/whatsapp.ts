import type { CotizacionPublica as Cotizacion } from "./servicio";

/** Texto para enviar la simulación por WhatsApp a la empresa. No incluye datos personales. */
export function mensajeWhatsApp(c: Cotizacion, formatear: (n: number) => string): string {
  const lineas = c.lineas.map((l) => `• ${l.cantidad} × ${l.nombre}`).join("\n");
  return [
    "Hola, quiero cotizar:",
    lineas,
    `Comuna: ${c.comuna}`,
    `Entrega: ${c.fechaEntrega}`,
    `Frecuencia: ${c.frecuencia}`,
    `Total simulado en el sitio: ${formatear(c.total)} IVA incluido`,
  ].join("\n");
}
