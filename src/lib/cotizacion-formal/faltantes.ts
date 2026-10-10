import { validarRut } from "../chile/rut";
import { telefonoWhatsApp } from "../chile/telefono";
import type { Borrador } from "./esquema";
import type { Destinatario, Emisor } from "./tipos";

export interface DatosFaltantes {
  /** Bloquean la emisión. */
  paraEmitir: string[];
  /** Bloquean el envío por correo desde el sistema. */
  paraCorreo: string[];
  /** Bloquean abrir WhatsApp con el número del destinatario. */
  paraWhatsapp: string[];
  /** No bloquean, pero conviene completarlos. */
  recomendados: string[];
}

export function nombreDestinatario(d: Pick<Destinatario, "razon_social" | "nombre_fantasia" | "nombre_contacto">): string {
  return d.razon_social?.trim() || d.nombre_fantasia?.trim() || d.nombre_contacto?.trim() || "Sin nombre";
}

/** Revisa qué datos faltan para emitir y enviar una cotización. */
export function datosFaltantes(d: Destinatario, b: Borrador, emisor: Emisor | null): DatosFaltantes {
  const paraEmitir: string[] = [];
  const paraCorreo: string[] = [];
  const paraWhatsapp: string[] = [];
  const recomendados: string[] = [];

  if (!d.razon_social?.trim() && !d.nombre_contacto?.trim()) paraEmitir.push("Nombre o razón social del destinatario");
  if (b.lineas.length === 0) paraEmitir.push("Al menos un producto");
  if (!b.comuna) paraEmitir.push("Comuna de despacho");
  if (!emisor) paraEmitir.push("Datos de la empresa emisora");
  else {
    if (!emisor.razonSocial || !emisor.rut || !emisor.direccion) paraEmitir.push("Razón social, RUT y dirección de Ríos de Manantiales");
    if (!emisor.datosBancarios?.banco || !emisor.datosBancarios.numeroCuenta) {
      recomendados.push("Datos bancarios para transferencia (Configuración); el PDF saldrá sin ellos");
    }
  }

  if (!d.correo) paraCorreo.push("Correo del destinatario");
  if (!telefonoWhatsApp(d.telefono)) paraWhatsapp.push("Teléfono móvil chileno del destinatario");

  if (d.tipo === "empresa") {
    if (!d.rut) recomendados.push("RUT de la empresa");
    if (!d.razon_social) recomendados.push("Razón social");
    if (!d.giro) recomendados.push("Giro");
  }
  if (d.rut && !validarRut(d.rut)) paraEmitir.push("El RUT registrado no es válido");
  if (!b.direccion && !d.direccion) recomendados.push("Dirección de despacho");
  if (!d.nombre_contacto) recomendados.push("Nombre de la persona de contacto");

  return { paraEmitir, paraCorreo, paraWhatsapp, recomendados };
}
