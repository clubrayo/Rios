/**
 * Cotizador público (sitio web, sin login).
 *
 * - La entrada solo admite comuna, productos con cantidad, frecuencia y fecha.
 *   Cualquier otro campo (precio, descuento, crédito, total…) se rechaza.
 * - Precios, cobertura y reglas se leen desde la fuente de datos del servidor.
 * - Los montos los calcula el motor determinista existente (pricing/engine.ts).
 * - El público nunca recibe crédito: eso depende de la ficha de cliente.
 * - En modo DEMO no se guarda ni se asigna folio: es una simulación.
 */
import { z } from "zod";
import { textoHorarioEntrega } from "../datos/horario-publico";
import { cotizar, primeraFechaEntrega } from "../pricing/engine";
import type { Cotizacion, ErrorCotizacion } from "../pricing/types";
import type { FuenteDatos } from "../datos/tipos";

export const esquemaSolicitudPublica = z
  .object({
    comuna: z.string().trim().min(2, "Indica la comuna de despacho.").max(60),
    lineas: z
      .array(
        z
          .object({
            productoId: z.string().trim().min(1).max(40),
            cantidad: z.number().int("La cantidad debe ser un número entero.").min(1).max(10_000),
          })
          .strict(),
      )
      .min(1, "Agrega al menos un producto.")
      .max(20),
    frecuencia: z.enum(["puntual", "semanal", "quincenal", "mensual"]),
    fechaEntrega: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha con formato AAAA-MM-DD.")
      .nullable()
      .optional(),
  })
  .strict();

export type SolicitudPublica = z.infer<typeof esquemaSolicitudPublica>;

/** Lo que ve el público: sin la copia interna de reglas (límites del agente, etc.). */
export type CotizacionPublica = Omit<Cotizacion, "reglasAplicadas">;

export type RespuestaCotizador =
  | { ok: true; modo: FuenteDatos["modo"]; cotizacion: CotizacionPublica }
  | { ok: false; tipo: "entrada_invalida"; errores: { campo: string; mensaje: string }[] }
  | { ok: false; tipo: "regla_comercial"; errores: ErrorCotizacion[] };

export async function cotizarPublico(entrada: unknown, fuente: FuenteDatos, ahora = new Date()): Promise<RespuestaCotizador> {
  const r = esquemaSolicitudPublica.safeParse(entrada);
  if (!r.success) {
    return {
      ok: false,
      tipo: "entrada_invalida",
      errores: r.error.issues.map((i) => ({
        campo: i.path.join(".") || "solicitud",
        mensaje: i.code === "unrecognized_keys" ? `Campo no permitido: ${i.keys.join(", ")}.` : i.message,
      })),
    };
  }

  const [productos, tramos, coberturas, reglas] = await Promise.all([
    fuente.productos(),
    fuente.tramos(),
    fuente.coberturas(),
    fuente.reglas(),
  ]);

  const resultado = cotizar(
    { ...r.data, fechaEntrega: r.data.fechaEntrega ?? null, clienteConCreditoAutorizado: false },
    { productos, tramos, coberturas, reglas, ahora },
  );
  if (!resultado.ok) return { ok: false, tipo: "regla_comercial", errores: resultado.errores };
  const { reglasAplicadas: _interno, ...publica } = resultado.cotizacion;
  return { ok: true, modo: fuente.modo, cotizacion: publica };
}

export async function disponibilidad(fuente: FuenteDatos, ahora = new Date()) {
  const reglas = await fuente.reglas();
  return {
    primeraFecha: primeraFechaEntrega(reglas, ahora),
    diasEntrega: reglas.diasEntrega,
    horaInicio: reglas.horaInicioEntrega,
    horaFin: reglas.horaFinEntrega,
    horarioEntrega: reglas.horarioEntrega ?? null,
    horario: textoHorarioEntrega(reglas),
    anticipacionHoras: reglas.anticipacionHoras,
  };
}
