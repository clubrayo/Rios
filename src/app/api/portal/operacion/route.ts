import { conPropietario } from "@/lib/portal/guardia";
import { fallo, leerJson, ok } from "@/lib/portal/api";
import { configuracionOperacion } from "@/lib/portal/esquemas-operacion";
import { traducirError } from "@/lib/portal/repo";

/** Horario de reparto y de atención por día, mínimos y reglas de pedidos a domicilio. */
export const PUT = conPropietario(async ({ sb, req }) => {
  const v = configuracionOperacion.safeParse(await leerJson(req, 10_000));
  if (!v.success) return fallo(400, v.error.issues[0]?.message ?? "Datos no válidos.");
  const c = v.data;
  const d = c.domicilio;
  // Los días de reparto y las horas de referencia los deriva la base desde el horario por día.
  const r1 = await sb.from("configuracion").update({
    horario_reparto: c.horarioReparto,
    horario_atencion_telefonica: Object.keys(c.horarioAtencion).length ? c.horarioAtencion : null,
    anticipacion_horas: c.anticipacionHoras,
    anticipacion_cambio_horas: c.anticipacionCambioHoras,
    calendario_confirmado: c.calendarioConfirmado,
    pedido_minimo_unidades: c.pedidoMinimoEmpresas,
  }).eq("id", 1).select("id");
  const e1 = traducirError(r1.error);
  if (e1) throw e1;
  if (!r1.data?.length) return fallo(403, "No se pudo guardar la configuración.");
  const r2 = await sb.from("configuracion_domicilio").update({
    habilitado: d.habilitado,
    medios_pago: d.mediosPago,
    despachar_con_pago_pendiente: d.despacharConPagoPendiente,
    monto_minimo_neto: d.montoMinimoNeto,
    unidades_minimas: d.unidadesMinimas,
    max_unidades_por_pedido: d.maxUnidadesPorPedido,
    capacidad_diaria_unidades: d.capacidadDiariaUnidades,
    max_pendientes_por_telefono: d.maxPendientesPorTelefono,
    dias_reserva_max: d.diasReservaMax,
    deposito_direccion: d.depositoDireccion || null,
    deposito_lat: d.depositoLat,
    deposito_lng: d.depositoLng,
    regresar_al_deposito: d.regresarAlDeposito,
  }).eq("id", 1).select("id");
  const e2 = traducirError(r2.error);
  if (e2) throw e2;
  if (!r2.data?.length) return fallo(403, "No se pudo guardar la configuración de domicilio.");
  return ok();
});
