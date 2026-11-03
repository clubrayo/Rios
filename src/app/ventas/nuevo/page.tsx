import type { Metadata } from "next";
import { paginaVendedor } from "@/lib/auth/servidor";
import { datosPaginaDomicilio } from "@/lib/domicilio/servicio";
import { describirHorario } from "@/lib/chile/horario-semana";
import { Titulo } from "@/components/portal/ui";
import { FormularioPedido } from "@/components/domicilio/FormularioPedido";

export const metadata: Metadata = { title: "Nuevo pedido" };

/** Mismo formulario y validaciones que el pedido web; la base lo atribuye al vendedor de la sesión. */
export default async function NuevoPedidoVendedor() {
  const a = await paginaVendedor("/ventas/nuevo");
  if ("noConfigurado" in a) return null;
  const d = await datosPaginaDomicilio();
  const horario = describirHorario(d.horarioReparto);
  return (
    <>
      <Titulo>Nuevo pedido</Titulo>
      <p className="mb-6 max-w-3xl text-marino-suave">
        Ingresa los datos del cliente y de la entrega. El pedido queda a tu nombre automáticamente y sigue el flujo normal:
        pendiente de confirmación, planificación y reparto. Atención y reparto {horario ?? "en días hábiles"}; sin sábados, domingos ni feriados.
      </p>
      {d.config.habilitado ? <FormularioPedido d={d} modo="vendedor" /> : <p className="rounded-xl bg-white p-6">Los pedidos a domicilio están pausados.</p>}
    </>
  );
}
