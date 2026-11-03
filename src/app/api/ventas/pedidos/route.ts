import { esquemaPedidoDomicilio, erroresZod, aRpcPedido } from "@/lib/domicilio/esquema";
import { conVendedor } from "@/lib/portal/guardia";
import { leerJson } from "@/lib/portal/api";
import { responder } from "@/lib/domicilio/http";
import { rpc } from "@/lib/reparto/repo";
import { crearLimitador } from "@/lib/limite";

// Por cuenta: 30 pedidos cada 10 minutos (la base agrega sus límites globales y por teléfono).
const permitir = crearLimitador(30, 10 * 60_000);

/**
 * Pedido ingresado por un vendedor. Mismas validaciones que el formulario público y
 * mismo flujo (pendiente de confirmación → planificación → reparto). El vendedor se
 * toma de la sesión en la base (crear_pedido_vendedor); cualquier campo de vendedor
 * enviado en el cuerpo se descarta.
 */
export const POST = conVendedor(async ({ sb, usuario, req }) => {
  const v = esquemaPedidoDomicilio.safeParse(await leerJson(req, 20_000));
  if (!v.success) return responder({ ok: false, errores: erroresZod(v.error) }, 400);
  if (!permitir(usuario.id)) return responder({ ok: false, error: "Ingresaste muchos pedidos seguidos. Espera unos minutos." }, 429);
  const r = await rpc<{ ok: true; repetido: boolean; numero: string; token?: string; total: number; fechaProgramada: string; medioPago: string }>(
    sb, "crear_pedido_vendedor", { p: aRpcPedido(v.data) },
  );
  return responder({ ...r }, r.repetido ? 200 : 201);
});
