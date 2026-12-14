import { conPropietario } from "@/lib/portal/guardia";
import { exigirUuid, fallo, leerJson, ok } from "@/lib/portal/api";
import { programarPedidoEmpresa } from "@/lib/portal/esquemas-operacion";
import { rpc } from "@/lib/portal/repo";

/**
 * Crea el pedido de reparto de una cotización de empresa aceptada que quedó por programar
 * (sin fecha, o le faltaba dirección o teléfono). La base valida calendario, cobertura y duplicados.
 */
export const POST = conPropietario<{ id: string }>(async ({ sb, req, params }) => {
  exigirUuid(params.id);
  const v = programarPedidoEmpresa.safeParse(await leerJson(req, 2000));
  if (!v.success) return fallo(400, v.error.issues[0]?.message ?? "Datos no válidos.");
  const r = await rpc<{ id: string; numero: string; fechaProgramada: string }>(sb, "programar_pedido_empresa", {
    p_cotizacion: params.id,
    p_fecha: v.data.fecha,
    p_telefono: v.data.telefono || null,
    p_direccion: v.data.direccion || null,
  });
  return ok({ pedido: r });
});
