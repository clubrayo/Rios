import { z } from "zod";

/**
 * Contenido editable de un borrador. Lo envía el portal y se valida en el servidor.
 * No incluye montos: subtotal, IVA y total los calcula siempre el servidor.
 */
export const esquemaBorrador = z
  .object({
    lineas: z
      .array(
        z
          .object({
            productoId: z.string().trim().min(1).max(60),
            cantidad: z.number().int("La cantidad debe ser un número entero.").min(1, "La cantidad mínima es 1.").max(100_000),
            /** Precio neto unitario acordado. null = precio de catálogo. */
            precioUnitarioNeto: z.number().int("El precio debe estar en pesos, sin decimales.").min(0).max(100_000_000).nullable().default(null),
            descuentoPorcentaje: z.number().min(0).max(50, "El descuento máximo por línea es 50 %.").multipleOf(0.01).default(0),
          })
          .strict(),
      )
      .max(30)
      .default([])
      .refine((l) => new Set(l.map((x) => x.productoId)).size === l.length, "Cada producto puede aparecer una sola vez."),
    comuna: z.string().trim().max(60).nullable().default(null),
    direccion: z.string().trim().max(200).nullable().default(null),
    fechaEntrega: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha con formato AAAA-MM-DD.").nullable().default(null),
    frecuencia: z.enum(["puntual", "semanal", "quincenal", "mensual"]).default("puntual"),
    /** Despacho neto. null = tarifa configurada para la comuna (hoy sin costo en la RM). */
    despachoNeto: z.number().int().min(0).max(10_000_000).nullable().default(null),
    /** Crédito a 30 días: lo decide el propietario al cotizar. */
    credito: z.boolean().default(false),
    /** Texto libre que reemplaza la condición de pago calculada. */
    condicionPago: z.string().trim().max(300).nullable().default(null),
    vigenciaDias: z.number().int().min(1).max(90).default(15),
    observaciones: z.string().trim().max(1500).nullable().default(null),
  })
  .strict();

export type Borrador = z.infer<typeof esquemaBorrador>;

export const BORRADOR_VACIO: Borrador = esquemaBorrador.parse({});

/** Convierte "" en null en los campos de texto opcionales. */
export function limpiarBorrador(b: Borrador): Borrador {
  const vacio = (s: string | null) => (s && s.trim() !== "" ? s.trim() : null);
  return {
    ...b,
    comuna: vacio(b.comuna),
    direccion: vacio(b.direccion),
    condicionPago: vacio(b.condicionPago),
    observaciones: vacio(b.observaciones),
  };
}

export function erroresZod(e: z.ZodError): { campo: string; mensaje: string }[] {
  return e.issues.map((i) => ({
    campo: i.path.join(".") || "datos",
    mensaje: i.code === "unrecognized_keys" ? `Campo no permitido: ${i.keys.join(", ")}.` : i.message,
  }));
}
