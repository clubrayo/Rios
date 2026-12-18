import type { Metadata } from "next";
import { paginaPropietario } from "@/lib/auth/servidor";
import { traducirError } from "@/lib/portal/repo";
import Link from "next/link";
import { aConfigDomicilio } from "@/lib/domicilio/servicio";
import type { HorarioSemana } from "@/lib/chile/horario-semana";
import { aLocal } from "@/lib/chile/fecha";
import { Titulo } from "@/components/portal/ui";
import { FechasCalendario, FilaCobertura, FormularioOperacion } from "@/components/operacion/Operacion";

export const metadata: Metadata = { title: "Operación" };

export default async function Operacion() {
  const a = await paginaPropietario("/portal/operacion");
  if ("noConfigurado" in a) return null;
  const sb = a.supabase;
  const hoy = aLocal(new Date()).fecha;
  const [cfg, cdom, cob, sin, extra] = await Promise.all([
    sb.from("configuracion").select("horario_reparto, horario_atencion_telefonica, anticipacion_horas, anticipacion_cambio_horas, calendario_confirmado, pedido_minimo_unidades, medios_pago").eq("id", 1).single(),
    sb.from("configuracion_domicilio").select("*").eq("id", 1).single(),
    sb.from("cobertura_comunas").select("comuna, costo_despacho_neto, activa").order("comuna"),
    sb.from("fechas_sin_entrega").select("fecha, motivo").gte("fecha", hoy).order("fecha"),
    sb.from("fechas_reparto_extra").select("fecha, motivo").gte("fecha", hoy).order("fecha"),
  ]);
  for (const r of [cfg, cdom, cob, sin, extra]) {
    const e = traducirError(r.error);
    if (e) throw e;
  }
  const c = cfg.data!;
  return (
    <>
      <Titulo>Operación</Titulo>
      <p className="mb-6 max-w-3xl text-marino-suave">Calendario, horarios, reglas de pedidos a domicilio y cobertura. Los productos están en Portal › Productos. Lo que no esté definido queda vacío: el sistema no inventa valores.</p>
      <div className="space-y-6">
        <FormularioOperacion c={{
          horarioReparto: (c.horario_reparto as HorarioSemana | null) ?? {}, horarioAtencion: (c.horario_atencion_telefonica as HorarioSemana | null) ?? {},
          anticipacionHoras: c.anticipacion_horas, anticipacionCambioHoras: c.anticipacion_cambio_horas, calendarioConfirmado: c.calendario_confirmado, pedidoMinimoEmpresas: c.pedido_minimo_unidades,
          mediosGenerales: c.medios_pago, domicilio: aConfigDomicilio(cdom.data),
        }} />
        <FechasCalendario sinEntrega={sin.data ?? []} extra={extra.data ?? []} />
        <section className="rounded-xl border border-celeste-borde bg-white p-5">
          <h2 className="text-xl font-bold">Productos y precios</h2>
          <p className="mt-1 text-sm text-marino-suave">Se administran en <Link href="/portal/productos" className="font-semibold text-agua underline">Portal › Productos</Link>: datos, canales, precios, envases, carga, stock e historial de precios.</p>
        </section>
        <section className="rounded-xl border border-celeste-borde bg-white p-5">
          <h2 className="text-xl font-bold">Cobertura y despacho</h2>
          <div className="mt-2 divide-y divide-celeste-borde">
            {(cob.data ?? []).map((x: { comuna: string; costo_despacho_neto: number; activa: boolean }) => <FilaCobertura key={x.comuna} comuna={x.comuna} costo={Number(x.costo_despacho_neto)} activa={x.activa} />)}
          </div>
        </section>
      </div>
    </>
  );
}
