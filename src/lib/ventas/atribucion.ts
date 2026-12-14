/**
 * Textos de "Ingresado por" y "Venta atribuida a" de un pedido. Son dos datos distintos:
 * quién lo cargó en el sistema (ingresado_por) y a quién se reconoce la venta (origen + vendedor).
 * Los pedidos anteriores a la etapa 5.3 no tienen ingresado_por: se deduce del origen.
 */
export type Ingreso = "cliente" | "vendedor" | "propietario";

export interface DatosAtribucion {
  origen: string;
  ingresadoPor: string | null;
  vendedor: string | null;
}

export function ingresoEfectivo(d: Pick<DatosAtribucion, "origen" | "ingresadoPor">): Ingreso {
  if (d.ingresadoPor === "cliente" || d.ingresadoPor === "vendedor" || d.ingresadoPor === "propietario") return d.ingresadoPor;
  if (d.origen === "vendedor") return "vendedor";
  if (d.origen === "propietario" || d.origen === "empresa") return "propietario";
  return "cliente";
}

export function textoIngresadoPor(d: DatosAtribucion): string {
  switch (ingresoEfectivo(d)) {
    case "propietario":
      return d.origen === "empresa" ? "Mauricio Ríos (al aceptar la cotización)" : "Mauricio Ríos (propietario)";
    case "vendedor":
      return `${d.vendedor ?? "Vendedor"} (vendedor)`;
    default:
      return "El cliente (formulario web)";
  }
}

export function textoAtribuidaA(d: DatosAtribucion): string {
  if (d.origen === "vendedor") return `${d.vendedor ?? "Vendedor"} (vendedor)`;
  if (d.origen === "propietario") return "Mauricio Ríos (venta propia)";
  if (d.origen === "empresa") return "Mauricio Ríos (pedido de empresa)";
  return "Venta web (sin vendedor)";
}

/** Texto del evento "creado" del historial. */
export function textoEventoCreado(d: Record<string, unknown>): string | null {
  const atribuido = typeof d.atribuidoA === "string" ? d.atribuidoA : null;
  if (d.ingresadoPor === "propietario") {
    if (atribuido) return `ingresado por Mauricio · venta atribuida a ${atribuido}`;
    if (d.origen === "propietario") return "ingresado por Mauricio · venta propia";
  }
  if (typeof d.vendedor === "string") return `ingresado por ${d.vendedor}`;
  return null;
}
