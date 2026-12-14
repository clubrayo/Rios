/** Esquemas de las acciones del portal sobre pedidos, reparto, operación y flota. */
import { z } from "zod";
import { esFechaValida } from "../chile/fecha";

const fecha = z.string().refine(esFechaValida, "Fecha no válida");
const motivo = z.string().trim().min(3, "Indica el motivo").max(500);
const uuid = z.string().uuid();
const monto = z.number().int().min(1).max(100_000_000);

export const accionPedido = z.discriminatedUnion("accion", [
  z.object({ accion: z.literal("confirmar_telefono"), nota: z.string().trim().min(3, "Anota con quién hablaste y qué se acordó").max(500) }),
  z.object({ accion: z.literal("anular"), motivo }),
  z.object({ accion: z.literal("reprogramar"), fecha, motivo }),
  z.object({ accion: z.literal("registrar_pago"), monto, medio: z.enum(["transferencia", "efectivo"]), nota: z.string().trim().max(300).optional() }),
  z.object({ accion: z.literal("notas"), notas: z.string().max(2000) }),
  z.object({ accion: z.literal("ubicacion"), lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180), detalle: z.string().trim().max(200).optional() }),
  z.object({ accion: z.literal("no_localizable"), detalle: z.string().trim().min(3, "Indica qué falta para ubicarla").max(200) }),
  z.object({ accion: z.literal("geocodificar") }),
  z.object({ accion: z.literal("agregar_a_ruta"), rutaId: uuid }),
]);

/** Programar el pedido de una cotización de empresa aceptada (fecha y, si faltan, contacto y dirección). */
export const programarPedidoEmpresa = z.object({
  fecha,
  telefono: z.string().trim().max(30).optional(),
  direccion: z.string().trim().max(200).optional(),
}).strict();

export const revisionComprobante = z.discriminatedUnion("aprobar", [
  z.object({ aprobar: z.literal(true), monto, nota: z.string().trim().max(500).optional() }),
  z.object({ aprobar: z.literal(false), nota: z.string().trim().min(3, "Indica el motivo del rechazo").max(500) }),
]);

export const accionRuta = z.discriminatedUnion("accion", [
  z.object({ accion: z.literal("iniciar") }),
  z.object({ accion: z.literal("cerrar") }),
  z.object({ accion: z.literal("asignar_repartidor"), repartidorId: uuid.nullable() }),
  z.object({ accion: z.literal("reordenar"), paradas: z.array(uuid).max(200) }),
  z.object({ accion: z.literal("optimizar") }),
]);

export const accionParada = z.discriminatedUnion("accion", [
  z.object({ accion: z.literal("mover"), rutaId: uuid }),
  z.object({ accion: z.literal("retirar"), motivo: z.string().trim().max(300).optional() }),
]);

/** Cierre de una parada (repartidor o propietario). La clave evita duplicados al reintentar. */
export const cierreParada = z
  .object({
    resultado: z.enum(["ENTREGADO", "NO_ENTREGADO", "CAMBIO_DE_FECHA"]),
    receptor: z.string().trim().max(120).optional(),
    motivo: z.string().trim().max(500).optional(),
    nuevaFecha: fecha.optional(),
    observaciones: z.string().trim().max(500).optional(),
    pagoDeclarado: z.number().int().min(0).max(100_000_000).optional(),
    idempotencyKey: uuid,
  })
  .superRefine((v, ctx) => {
    if (v.resultado === "ENTREGADO" && (!v.receptor || v.receptor.length < 2)) ctx.addIssue({ code: "custom", path: ["receptor"], message: "Indica quién recibió" });
    if (v.resultado !== "ENTREGADO" && (!v.motivo || v.motivo.length < 3)) ctx.addIssue({ code: "custom", path: ["motivo"], message: "Indica el motivo" });
    if (v.resultado === "CAMBIO_DE_FECHA" && !v.nuevaFecha) ctx.addIssue({ code: "custom", path: ["nuevaFecha"], message: "Indica la nueva fecha" });
  });

export const crearRuta = z.object({ fecha, vehiculoId: uuid });
export const planificar = z.object({ fecha });
export const revertirCierre = z.object({ motivo: z.string().trim().min(3, "Indica el motivo de la corrección").max(500) });

const hora = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Hora no válida (HH:MM)");

const ventana = z.object({ inicio: hora, fin: hora }).refine((v) => v.fin > v.inicio, "La hora de término debe ser posterior a la de inicio");
const horarioSemana = z.partialRecord(z.enum(["1", "2", "3", "4", "5", "6", "7"]), ventana);

export const configuracionOperacion = z
  .object({
    horarioReparto: horarioSemana.refine((h) => Object.keys(h).length > 0, "Marca al menos un día de reparto"),
    horarioAtencion: horarioSemana,
    anticipacionHoras: z.number().int().min(0).max(168),
    anticipacionCambioHoras: z.number().int().min(0).max(168),
    calendarioConfirmado: z.boolean(),
    pedidoMinimoEmpresas: z.number().int().min(0).max(10_000),
    domicilio: z.object({
      habilitado: z.boolean(),
      mediosPago: z.array(z.enum(["transferencia", "efectivo"])).max(2),
      despacharConPagoPendiente: z.boolean(),
      montoMinimoNeto: z.number().int().min(0).max(10_000_000),
      unidadesMinimas: z.number().int().min(0).max(1000),
      maxUnidadesPorPedido: z.number().int().min(1).max(10_000),
      capacidadDiariaUnidades: z.number().positive().max(100_000).nullable(),
      maxPendientesPorTelefono: z.number().int().min(1).max(50),
      diasReservaMax: z.number().int().min(1).max(120),
      depositoDireccion: z.string().trim().max(200).nullable(),
      depositoLat: z.number().min(-34.4).max(-32.8).nullable(),
      depositoLng: z.number().min(-71.8).max(-69.7).nullable(),
      regresarAlDeposito: z.boolean(),
    }),
  })
  .superRefine((v, ctx) => {
    if ((v.domicilio.depositoLat === null) !== (v.domicilio.depositoLng === null)) ctx.addIssue({ code: "custom", path: ["domicilio", "depositoLng"], message: "Indica latitud y longitud del punto de salida" });
  });

export const fechaCalendario = z.object({ tipo: z.enum(["sin_entrega", "extra"]), fecha, motivo: z.string().trim().min(2).max(200) });
export const quitarFechaCalendario = z.object({ tipo: z.enum(["sin_entrega", "extra"]), fecha });

export const productoOperacion = z
  .object({
    precioNeto: z.number().int().min(0).max(100_000_000).nullable(),
    esPrecioDemo: z.boolean(),
    activo: z.boolean(),
    ventaDomicilio: z.boolean(),
    retornable: z.boolean(),
    precioEnvaseNeto: z.number().int().min(0).max(1_000_000).nullable(),
    precioDomicilio: z.number().int().min(0).max(100_000_000).nullable(),
    precioEnvaseDomicilio: z.number().int().min(0).max(1_000_000).nullable(),
    unidadesCarga: z.number().positive().max(100),
  })
  .refine((v) => v.retornable || (v.precioEnvaseNeto === null && v.precioEnvaseDomicilio === null), { path: ["precioEnvaseNeto"], message: "Solo los productos retornables tienen precio de envase" });

export const coberturaOperacion = z.object({ comuna: z.string().trim().min(2).max(60), costoDespachoNeto: z.number().int().min(0).max(1_000_000), activa: z.boolean() });

export const vehiculo = z.object({
  nombre: z.string().trim().min(1).max(80),
  patente: z.string().trim().max(12).nullable(),
  capacidadUnidades: z.number().positive().max(10_000),
  repartidorId: uuid.nullable(),
  activo: z.boolean(),
});

export const repartidor = z.object({
  nombre: z.string().trim().min(2).max(120),
  telefono: z.string().trim().max(30).nullable(),
  activo: z.boolean(),
});

export const vincularRepartidor = z.object({ correo: z.string().trim().email().max(254) });

/** "-33.45, -70.66" (copiado de Google Maps) => {lat, lng}. */
export function leerCoordenadas(t: string): { lat: number; lng: number } | null {
  const m = t.trim().match(/^(-?\d{1,2}(?:\.\d+)?)\s*[,; ]\s*(-?\d{1,3}(?:\.\d+)?)$/);
  if (!m) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
}
