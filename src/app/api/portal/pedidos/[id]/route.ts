import { conPropietario } from "@/lib/portal/guardia";
import { exigirUuid, fallo, leerJson, ok } from "@/lib/portal/api";
import { accionPedido } from "@/lib/portal/esquemas-operacion";
import { rpc } from "@/lib/reparto/repo";
import { geocodificarPedido } from "@/lib/reparto/servicio";

/** Acciones del propietario sobre un pedido. Cada una queda en el historial del pedido (la base lo registra). */
export const POST = conPropietario<{ id: string }>(async ({ sb, req, params }) => {
  exigirUuid(params.id);
  const v = accionPedido.safeParse(await leerJson(req, 4_000));
  if (!v.success) return fallo(400, v.error.issues[0]?.message ?? "Datos no válidos.");
  const a = v.data;
  const id = params.id;
  switch (a.accion) {
    case "confirmar_telefono":
      await rpc(sb, "confirmar_pedido_telefono", { p_id: id, p_nota: a.nota });
      break;
    case "anular":
      await rpc(sb, "anular_pedido", { p_id: id, p_motivo: a.motivo });
      break;
    case "reprogramar":
      await rpc(sb, "reprogramar_pedido", { p_id: id, p_fecha: a.fecha, p_motivo: a.motivo });
      break;
    case "registrar_pago":
      await rpc(sb, "registrar_pago", { p_id: id, p_monto: a.monto, p_medio: a.medio, p_nota: a.nota ?? null });
      break;
    case "notas":
      await rpc(sb, "actualizar_notas_pedido", { p_id: id, p_notas: a.notas });
      break;
    case "ubicacion":
      await rpc(sb, "actualizar_ubicacion", { p_id: id, p_lat: a.lat, p_lng: a.lng, p_fuente: "manual", p_detalle: a.detalle ?? null });
      break;
    case "no_localizable":
      await rpc(sb, "actualizar_ubicacion", { p_id: id, p_lat: null, p_lng: null, p_fuente: "manual", p_detalle: a.detalle });
      break;
    case "geocodificar":
      return ok({ resultado: await geocodificarPedido(sb, id) });
    case "agregar_a_ruta":
      await rpc(sb, "agregar_a_ruta", { p_pedido: id, p_ruta: a.rutaId });
      break;
  }
  return ok();
});
