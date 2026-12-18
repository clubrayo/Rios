import { z } from "zod";
import { esFechaValida } from "../chile/fecha";

/** Normaliza un teléfono chileno a +56XXXXXXXXX (fijo o móvil) o null. Igual que telefono_cl() en SQL. */
export function telefonoCl(t: string | null | undefined): string | null {
  const d = (t ?? "").replace(/\D/g, "");
  if (/^56[2-9]\d{8}$/.test(d)) return `+${d}`;
  if (/^[2-9]\d{8}$/.test(d)) return `+56${d}`;
  return null;
}

const texto = (min: number, max: number, campo: string) =>
  z.string({ error: `Falta ${campo}` }).trim().min(min, `Revisa ${campo}`).max(max, `${campo[0]!.toUpperCase()}${campo.slice(1)} es demasiado largo`);
const opcional = (max: number) => z.string().trim().max(max).optional().transform((v) => (v ? v : undefined));
const telefono = (campo: string) =>
  z.string({ error: `Falta ${campo}` }).refine((v) => telefonoCl(v) !== null, `${campo[0]!.toUpperCase()}${campo.slice(1)} no es un número chileno válido`);

export const esquemaLinea = z.object({
  productoId: z.string().min(1).max(40),
  cantidad: z.number().int("Las cantidades deben ser números enteros").min(1).max(1000),
  envasesEntregados: z.number().int().min(0).max(1000).optional(),
});

export const esquemaCotizarDomicilio = z.object({
  comuna: z.string().trim().max(60),
  lineas: z.array(esquemaLinea).min(1, "Agrega al menos un producto").max(20),
});

/**
 * Formulario público de pedido. `sitioWeb` es un campo trampa (oculto para personas):
 * si viene con texto, el envío se descarta. `abiertoMs` es el tiempo que el formulario
 * estuvo abierto, para descartar envíos automáticos instantáneos.
 */
export const esquemaPedidoDomicilio = z
  .object({
    idempotencyKey: z.string().uuid("Recarga la página e inténtalo de nuevo"),
    solicitanteNombre: texto(2, 120, "tu nombre"),
    solicitanteTelefono: telefono("tu teléfono"),
    solicitanteCorreo: z.string().trim().max(254).email("El correo no es válido").optional().or(z.literal("").transform(() => undefined)),
    mismoReceptor: z.boolean(),
    destinatarioNombre: z.string().trim().max(120).optional(),
    destinatarioTelefono: z.string().max(30).optional(),
    direccion: texto(5, 200, "la dirección"),
    comuna: texto(2, 60, "la comuna"),
    referencias: opcional(300),
    instrucciones: opcional(500),
    lat: z.number().min(-90).max(90).optional(),
    lng: z.number().min(-180).max(180).optional(),
    fechaEntrega: z.string().refine(esFechaValida, "Elige una fecha de entrega"),
    medioPago: z.enum(["transferencia", "efectivo"], { error: "Elige un medio de pago" }),
    lineas: z.array(esquemaLinea).min(1, "Agrega al menos un producto").max(20),
    observaciones: opcional(500),
    aceptaContacto: z.literal(true, { error: "Debes aceptar que te contactemos para confirmar" }),
    sitioWeb: z.string().max(200).optional(),
    abiertoMs: z.number().min(0).optional(),
    /** Total que vio la persona (calculado por el servidor al armar el pedido). Si al confirmar el precio vigente es otro, se pide revisar. */
    totalMostrado: z.number().int().min(0).max(1_000_000_000).optional(),
  })
  .superRefine((v, ctx) => {
    if (!v.mismoReceptor) {
      if (!v.destinatarioNombre || v.destinatarioNombre.length < 2) ctx.addIssue({ code: "custom", path: ["destinatarioNombre"], message: "Falta el nombre de quien recibe" });
      if (!telefonoCl(v.destinatarioTelefono)) ctx.addIssue({ code: "custom", path: ["destinatarioTelefono"], message: "El teléfono de quien recibe no es válido" });
    }
    if ((v.lat === undefined) !== (v.lng === undefined)) ctx.addIssue({ code: "custom", path: ["lat"], message: "Ubicación incompleta" });
  });

export type PedidoDomicilioEntrada = z.infer<typeof esquemaPedidoDomicilio>;

/** Tiempo mínimo que una persona tarda en completar el formulario. */
export const TIEMPO_MINIMO_MS = 4_000;

export function erroresZod(e: z.ZodError): { campo: string; mensaje: string }[] {
  return e.issues.map((i) => ({ campo: i.path.join(".") || "solicitud", mensaje: i.message }));
}

/** Cuerpo que se envía a crear_pedido_domicilio (sin campos anti-abuso). */
export function aRpcPedido(p: PedidoDomicilioEntrada) {
  return {
    idempotencyKey: p.idempotencyKey,
    solicitanteNombre: p.solicitanteNombre,
    solicitanteTelefono: telefonoCl(p.solicitanteTelefono),
    solicitanteCorreo: p.solicitanteCorreo ?? null,
    mismoReceptor: p.mismoReceptor,
    destinatarioNombre: p.mismoReceptor ? null : p.destinatarioNombre,
    destinatarioTelefono: p.mismoReceptor ? null : telefonoCl(p.destinatarioTelefono),
    direccion: p.direccion,
    comuna: p.comuna,
    referencias: p.referencias ?? null,
    instrucciones: p.instrucciones ?? null,
    lat: p.lat ?? null,
    lng: p.lng ?? null,
    fechaEntrega: p.fechaEntrega,
    medioPago: p.medioPago,
    lineas: p.lineas,
    observaciones: p.observaciones ?? null,
    ...(p.totalMostrado !== undefined ? { totalMostrado: p.totalMostrado } : {}),
  };
}

/**
 * "Venta atribuida a" en un pedido que ingresa el propietario: su venta propia o el id de un vendedor.
 * Es obligatorio; la base verifica que el vendedor exista, esté activo y tenga cuenta vinculada.
 */
export const atribucionVenta = z.union([z.literal("propietario"), z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i)], {
  error: "Elige a quién se atribuye la venta",
});

/** Vendedor para crear_pedido_propietario (null = venta propia). */
export function vendedorDeAtribucion(a: z.infer<typeof atribucionVenta>): string | null {
  return a === "propietario" ? null : a.toLowerCase();
}

export const esquemaSeguimiento = z.object({
  numero: z.string().trim().regex(/^PD-\d{4}-\d{6}$/i, "Número de pedido no válido"),
  token: z.string().regex(/^[0-9a-f]{48}$/, "Enlace de seguimiento no válido"),
});
