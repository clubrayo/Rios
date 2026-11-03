/**
 * Mensaje de "siguiente paso" para el cliente después de enviar un pedido.
 * Depende del horario de atención telefónica configurado por la empresa; si no está
 * configurado, no se promete una hora concreta.
 */
import { aLocal, sumarDias } from "../chile/fecha";
import { describirHorario, diasDe, minutosDe, ventanaDeFecha } from "../chile/horario-semana";
import { fechaLarga } from "../formato";
import type { HorarioAtencion, MedioPago } from "./tipos";

export function atencionConfigurada(a: HorarioAtencion): boolean {
  return diasDe(a).length > 0;
}

/** "lun a vie 08:30–17:30" o null si no está configurado. */
export function describirAtencion(a: HorarioAtencion): string | null {
  return describirHorario(a, true);
}

export type EstadoAtencion =
  | { configurado: false }
  | { configurado: true; abierto: true }
  | { configurado: true; abierto: false; proximaFecha: string; proximaHora: string; esHoy: boolean };

/** ¿Estamos en horario de atención? Si no, cuándo abre (respeta el horario de cada día y los feriados). */
export function estadoAtencion(a: HorarioAtencion, ahora: Date, zona = "America/Santiago", feriados: string[] = []): EstadoAtencion {
  if (!atencionConfigurada(a)) return { configurado: false };
  const l = aLocal(ahora, zona);
  const actual = l.hora * 60 + l.minuto;
  const ventana = (f: string) => (feriados.includes(f) ? null : ventanaDeFecha(a, f));
  const hoy = ventana(l.fecha);
  if (hoy && actual >= minutosDe(hoy.inicio) && actual < minutosDe(hoy.fin)) return { configurado: true, abierto: true };
  if (hoy && actual < minutosDe(hoy.inicio)) return { configurado: true, abierto: false, proximaFecha: l.fecha, proximaHora: hoy.inicio, esHoy: true };
  let f = l.fecha;
  for (let i = 0; i < 30; i++) {
    f = sumarDias(f, 1);
    const v = ventana(f);
    if (v) return { configurado: true, abierto: false, proximaFecha: f, proximaHora: v.inicio, esHoy: false };
  }
  return { configurado: false };
}

/**
 * "Recibimos tu pedido fuera de nuestro horario de atención (lunes a viernes de 08:30 a 17:30).
 *  Será atendido el siguiente día hábil, lunes 9 de noviembre, a partir de las 08:30."
 */
export function avisoFueraDeHorario(e: Extract<EstadoAtencion, { abierto: false }>, a: HorarioAtencion): string {
  const horario = describirHorario(a);
  const cuando = e.esHoy ? `hoy a partir de las ${e.proximaHora}` : `el siguiente día hábil, ${fechaLarga(e.proximaFecha)}, a partir de las ${e.proximaHora}`;
  return `Estamos fuera de nuestro horario de atención${horario ? ` (${horario})` : ""}. Tu pedido será atendido ${cuando}.`;
}

export interface SiguientePaso {
  titulo: string;
  pasos: string[];
}

/** Texto que ve el cliente al terminar su pedido. */
export function siguientePaso(p: {
  numero: string;
  medioPago: MedioPago;
  atencion: HorarioAtencion;
  ahora: Date;
  zona?: string;
  feriados?: string[];
  hayDatosTransferencia: boolean;
}): SiguientePaso {
  const e = estadoAtencion(p.atencion, p.ahora, p.zona, p.feriados);
  const llamada =
    !e.configurado ? "Te llamaremos durante nuestro horario de atención para confirmar el pedido."
    : e.abierto ? "Te llamaremos durante el horario de atención de hoy para confirmar el pedido."
    : `${avisoFueraDeHorario(e, p.atencion)} Te llamaremos entonces para confirmar el pedido.`;
  const pasos = [
    `Guarda tu número de pedido: ${p.numero}.`,
    "Tu pedido quedó SOLICITADO y pendiente de confirmación: aún no está agendado en un reparto.",
  ];
  if (p.medioPago === "transferencia") {
    pasos.push(
      p.hayDatosTransferencia
        ? "Si quieres confirmarlo antes, transfiere el total y adjunta el comprobante en el seguimiento. Lo revisaremos y te avisaremos: subir el comprobante no confirma el pedido automáticamente."
        : "Al llamarte te daremos los datos para transferir. Después podrás adjuntar el comprobante en el seguimiento; lo revisaremos antes de confirmar.",
    );
    pasos.push(llamada.replace("para confirmar el pedido", "si aún no está confirmado"));
  } else {
    pasos.push(llamada);
  }
  return { titulo: "Recibimos tu pedido", pasos };
}
