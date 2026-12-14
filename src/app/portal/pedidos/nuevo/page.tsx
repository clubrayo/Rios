import type { Metadata } from "next";
import Link from "next/link";
import { paginaPropietario } from "@/lib/auth/servidor";
import { datosPaginaDomicilio } from "@/lib/domicilio/servicio";
import { describirHorario } from "@/lib/chile/horario-semana";
import { listarVendedores } from "@/lib/ventas/repo";
import { Titulo } from "@/components/portal/ui";
import { FormularioPedido } from "@/components/domicilio/FormularioPedido";

export const metadata: Metadata = { title: "Nuevo pedido" };

/**
 * Pedido ingresado por Mauricio. Mismo formulario y validaciones que el pedido web y el del
 * vendedor, más "Venta atribuida a": venta propia o un vendedor activo (lista leída de la base).
 */
export default async function NuevoPedidoPropietario() {
  const a = await paginaPropietario("/portal/pedidos/nuevo");
  if ("noConfigurado" in a) return null;
  const [d, vendedores] = await Promise.all([datosPaginaDomicilio(), listarVendedores(a.supabase)]);
  const activos = vendedores.filter((v) => v.activo && v.vinculado).map((v) => ({ id: v.id, nombre: v.nombre }));
  const horario = describirHorario(d.horarioReparto);
  return (
    <>
      <p className="mb-2"><Link href="/portal/pedidos" className="text-agua underline">← Pedidos</Link></p>
      <Titulo>Nuevo pedido</Titulo>
      <p className="mb-6 max-w-3xl text-marino-suave">
        Ingresa los datos del cliente y de la entrega, y elige a quién se atribuye la venta. El pedido sigue el flujo normal:
        pendiente de confirmación, planificación, ruta y entrega. Atención y reparto {horario ?? "en días hábiles"}; sin sábados, domingos ni feriados.
        {activos.length === 0 && " No hay vendedores activos con cuenta vinculada: solo se puede registrar como venta propia."}
      </p>
      {d.config.habilitado ? <FormularioPedido d={d} modo="propietario" vendedores={activos} /> : <p className="rounded-xl bg-white p-6">Los pedidos a domicilio están pausados (Operación › Domicilio).</p>}
    </>
  );
}
