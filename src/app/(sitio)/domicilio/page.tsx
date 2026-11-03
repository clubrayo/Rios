import type { Metadata } from "next";
import Link from "next/link";
import { datosPaginaDomicilio } from "@/lib/domicilio/servicio";
import { describirAtencion } from "@/lib/domicilio/horario";
import { describirHorario } from "@/lib/chile/horario-semana";
import { textoDiasSinReparto } from "@/lib/datos/horario-publico";
import { clp } from "@/lib/formato";
import { FormularioPedido } from "@/components/domicilio/FormularioPedido";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Pedir agua a domicilio",
  description: "Pide bidones de agua purificada a domicilio en la Región Metropolitana. Revisa precios, despacho y total antes de enviar, sin crear una cuenta.",
};

export default async function Domicilio() {
  const d = await datosPaginaDomicilio();
  const activas = d.coberturas.filter((c) => c.activa);
  const costos = new Set(activas.map((c) => c.costoDespachoNeto));
  const despacho = costos.size === 1 && costos.has(0) ? "Despacho sin costo" : "Despacho según comuna (se muestra en el total)";
  const atencion = describirAtencion(d.atencion);
  const horario = describirHorario(d.horarioReparto);
  const bidones = d.productos.filter((p) => p.categoria === "bidon" && p.precioFinal !== null);

  return (
    <div className="bg-celeste/50">
      <section className="contenedor py-10 sm:py-14">
        <p className="text-sm font-semibold uppercase tracking-wide text-agua">Pedidos a domicilio</p>
        <h1 className="mt-1 max-w-3xl text-4xl font-bold sm:text-5xl">Agua purificada en tu puerta</h1>
        <p className="mt-3 max-w-2xl text-lg text-marino-suave">
          Elige tus bidones, revisa el total (IVA incluido) y envía tu pedido sin crear una cuenta. Te contactamos para confirmarlo antes de agendarlo en un reparto.
        </p>

        <dl className="mt-8 grid gap-3 text-sm sm:grid-cols-2 xl:grid-cols-4">
          <div className="rounded-xl border border-celeste-borde bg-white p-4">
            <dt className="font-semibold">Cobertura</dt>
            <dd className="mt-1 text-marino-suave">{activas.length} comunas de la Región Metropolitana. {despacho}. <Link href="/cobertura" className="text-agua underline">Ver comunas</Link></dd>
          </div>
          <div className="rounded-xl border border-celeste-borde bg-white p-4">
            <dt className="font-semibold">Días y horario de reparto</dt>
            <dd className="mt-1 text-marino-suave">
              {horario ? `${horario[0]!.toUpperCase()}${horario.slice(1)}.` : "Por confirmar."} {textoDiasSinReparto(d.horarioReparto)} Pide con al menos {d.anticipacionHoras} horas de anticipación.
              {!d.calendarioConfirmado && <span className="block text-xs text-aviso-texto">Calendario referencial: las fechas disponibles se muestran en el formulario.</span>}
            </dd>
          </div>
          <div className="rounded-xl border border-celeste-borde bg-white p-4">
            <dt className="font-semibold">Precios (IVA incluido)</dt>
            <dd className="mt-1 text-marino-suave">
              {bidones.map((p) => `${p.nombre.replace("Bidón ", "Recarga ")}: ${clp(p.precioFinal!)}`).join(" · ")}.
              {bidones.some((p) => p.precioEnvaseFinal !== null) && " Si no tienes envase para cambiar, se suma el envase nuevo."}
              {d.config.unidadesMinimas > 0 && ` Mínimo ${d.config.unidadesMinimas} bidones por pedido.`}
            </dd>
          </div>
          <div className="rounded-xl border border-celeste-borde bg-white p-4">
            <dt className="font-semibold">Confirmación</dt>
            <dd className="mt-1 text-marino-suave">{atencion ? `Te llamamos para confirmar: ${atencion}. Si pides fuera de ese horario, te atendemos el siguiente día hábil desde las ${Object.values(d.atencion ?? {})[0]?.inicio ?? "08:30"}.` : "Te llamamos en horario laboral para confirmar."} Si pagas por transferencia, puedes adjuntar el comprobante.</dd>
          </div>
        </dl>
        {d.modo === "demo" && (
          <p role="note" className="mt-4 rounded-lg bg-aviso px-4 py-3 text-sm text-aviso-texto">
            Modo demostración: los pedidos aún no se guardan en línea. Precios, horarios y cobertura son los reales.
          </p>
        )}
      </section>

      <section className="contenedor pb-16">
        {d.config.habilitado ? (
          <FormularioPedido d={d} />
        ) : (
          <p className="rounded-xl bg-white p-6">Los pedidos a domicilio en línea están pausados. Escríbenos por WhatsApp o llámanos.</p>
        )}
      </section>
    </div>
  );
}
