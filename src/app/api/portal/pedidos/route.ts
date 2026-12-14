import { esquemaPedidoDomicilio, erroresZod, aRpcPedido, atribucionVenta, vendedorDeAtribucion } from "@/lib/domicilio/esquema";
import { conPropietario } from "@/lib/portal/guardia";
import { leerJson } from "@/lib/portal/api";
import { responder } from "@/lib/domicilio/http";
import { rpc } from "@/lib/reparto/repo";
import { crearLimitador } from "@/lib/limite";

// Por cuenta: 30 pedidos cada 10 minutos (la base agrega sus límites globales y por teléfono).
const permitir = crearLimitador(30, 10 * 60_000);

/**
 * Pedido ingresado por el propietario. Mismas validaciones y flujo que el formulario público y el
 * del vendedor. `ventaAtribuidaA` es obligatorio: "propietario" (venta propia, sin comisión) o el id
 * de un vendedor activo (comisión con las reglas vigentes). Quién lo ingresó sale de la sesión; la
 * base (crear_pedido_propietario) vuelve a exigir el rol de propietario y valida el vendedor.
 */
export const POST = conPropietario(async ({ sb, usuario, req }) => {
  const cuerpo = (await leerJson(req, 20_000)) as Record<string, unknown> | null;
  const a = atribucionVenta.safeParse(cuerpo && typeof cuerpo === "object" ? cuerpo.ventaAtribuidaA : undefined);
  const v = esquemaPedidoDomicilio.safeParse(cuerpo);
  if (!a.success || !v.success) {
    const errores = [
      ...(a.success ? [] : [{ campo: "ventaAtribuidaA", mensaje: "Elige a quién se atribuye la venta" }]),
      ...(v.success ? [] : erroresZod(v.error)),
    ];
    return responder({ ok: false, errores }, 400);
  }
  if (!permitir(usuario.id)) return responder({ ok: false, error: "Ingresaste muchos pedidos seguidos. Espera unos minutos." }, 429);
  const r = await rpc<{ ok: true; repetido: boolean; numero: string; token?: string; total: number; fechaProgramada: string; medioPago: string }>(
    sb, "crear_pedido_propietario", { p: aRpcPedido(v.data), p_vendedor: vendedorDeAtribucion(a.data) },
  );
  return responder({ ...r }, r.repetido ? 200 : 201);
});
