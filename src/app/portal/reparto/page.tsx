import type { Metadata } from "next";
import Link from "next/link";
import { paginaPropietario } from "@/lib/auth/servidor";
import { esFechaValida, sumarDias, aLocal } from "@/lib/chile/fecha";
import { fechaLarga } from "@/lib/formato";
import { listarRutas } from "@/lib/reparto/repo";
import { configMapas } from "@/lib/reparto/mapas/ors";
import { traducirError } from "@/lib/portal/repo";
import { ETIQUETA_ORDEN } from "@/lib/reparto/manifiesto";
import { Titulo, fechaHora } from "@/components/portal/ui";
import { Chip, ChipRuta } from "@/components/operacion/etiquetas";
import { AgregarPendiente, BotonPlanificar, CrearRuta } from "@/components/operacion/PanelReparto";

export const metadata: Metadata = { title: "Reparto" };

export default async function Reparto({ searchParams }: { searchParams: Promise<{ fecha?: string }> }) {
  const a = await paginaPropietario("/portal/reparto");
  if ("noConfigurado" in a) return null;
  const sb = a.supabase;
  const pedida = (await searchParams).fecha;
  const hoy = aLocal(new Date()).fecha;
  const fecha = pedida && esFechaValida(pedida) ? pedida : hoy;

  const [rutas, pendRes, sinConf, ejec, vehs, noOp] = await Promise.all([
    listarRutas(sb, fecha, fecha),
    sb.rpc("pedidos_sin_asignar", { p_fecha: fecha }),
    sb.from("pedidos_domicilio").select("id", { count: "exact", head: true }).eq("fecha_programada", fecha).eq("estado", "SOLICITADO").eq("confirmacion", "pendiente"),
    sb.from("ejecuciones_planificacion").select("id, origen, iniciada_en, estado, asignados, sin_asignar, sin_confirmar, observaciones").eq("fecha", fecha).order("iniciada_en", { ascending: false }).limit(5),
    sb.from("vehiculos").select("id, nombre").eq("activo", true).order("nombre"),
    sb.rpc("motivo_dia_no_operativo", { f: fecha }),
  ]);
  const diaNoOperativo = (noOp.data as string | null) ?? null;
  for (const r of [pendRes, ejec, vehs]) {
    const e = traducirError(r.error);
    if (e) throw e;
  }
  const pendientes = (pendRes.data ?? []) as { id: string; numero: string; comuna: string; carga: number; pago_estado: string; confirmado_en: string | null }[];
  const ejecuciones = (ejec.data ?? []) as { id: string; origen: string; iniciada_en: string; estado: string; asignados: number; sin_asignar: number; sin_confirmar: number; observaciones: string[] }[];
  const conRuta = new Set(rutas.map((r) => r.vehiculo_id));
  const vehiculosLibres = ((vehs.data ?? []) as { id: string; nombre: string }[]).filter((v) => !conRuta.has(v.id));
  const rutasAbiertas = rutas.filter((r) => r.estado === "planificada" || r.estado === "en_reparto").map((r) => ({ id: r.id, numero: r.numero, vehiculo: r.vehiculo }));
  const mapas = configMapas();

  return (
    <>
      <Titulo>Reparto</Titulo>
      <form className="mb-6 flex flex-wrap items-end gap-3">
        <Link className="boton boton-secundario" href={`/portal/reparto?fecha=${sumarDias(fecha, -1)}`} aria-label="Día anterior">←</Link>
        <label className="text-sm font-semibold">Fecha<input type="date" name="fecha" defaultValue={fecha} className="campo mt-1" /></label>
        <button className="boton boton-secundario">Ver</button>
        <Link className="boton boton-secundario" href={`/portal/reparto?fecha=${sumarDias(fecha, 1)}`} aria-label="Día siguiente">→</Link>
        <span className="ml-auto font-display text-xl font-bold">{fechaLarga(fecha)}{fecha === hoy && " (hoy)"}</span>
      </form>

      {diaNoOperativo && (
        <p role="note" className="mb-6 rounded-xl bg-aviso p-4 text-aviso-texto">
          <strong>Día sin atención ni reparto:</strong> {diaNoOperativo}. La planificación (automática de las 00:30 o manual) registra el motivo y termina sin crear rutas ni asignar pedidos.
        </p>
      )}
      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <div className="space-y-6">
          <section>
            <h2 className="mb-3 text-2xl font-bold">Rutas y manifiestos</h2>
            {rutas.length === 0 ? <p className="rounded-xl bg-white p-5 text-marino-suave">No hay rutas para esta fecha. Planifica o crea una ruta.</p> : (
              <ul className="grid gap-3 sm:grid-cols-2">
                {rutas.map((r) => (
                  <li key={r.id}>
                    <Link href={`/portal/reparto/${r.id}`} className="block rounded-xl border border-celeste-borde bg-white p-4 hover:border-agua">
                      <div className="flex items-center justify-between gap-2"><span className="font-display text-xl font-bold">{r.numero}</span><ChipRuta e={r.estado} /></div>
                      <p className="mt-1 text-sm">{r.vehiculo} · {r.repartidor ?? <span className="text-error">sin repartidor</span>}</p>
                      <p className="mt-1 text-sm text-marino-suave">{r.paradas} paradas ({r.pendientes} pendientes) · carga {r.carga}/{r.capacidad}</p>
                      <p className="mt-1 text-xs text-marino-suave">{ETIQUETA_ORDEN[r.orden_fuente]}</p>
                      {r.carga > r.capacidad && <p className="mt-1"><Chip tono="rojo">Supera la capacidad</Chip></p>}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-xl border border-celeste-borde bg-white p-5">
            <h2 className="text-xl font-bold">Confirmados pendientes de asignación</h2>
            <p className="mt-1 text-sm text-marino-suave">Pedidos confirmados para esta fecha que no están en una ruta (por ejemplo, confirmados después de las 00:30). Agrégalos a una ruta o cámbiales la fecha desde el pedido.</p>
            {pendientes.length === 0 ? <p className="mt-3 text-sm">Ninguno.</p> : (
              <ul className="mt-3 divide-y divide-celeste-borde text-sm">
                {pendientes.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span><Link href={`/portal/pedidos/${p.id}`} className="font-semibold text-agua underline">{p.numero}</Link> · {p.comuna} · carga {Number(p.carga)}{p.confirmado_en && <span className="text-xs text-marino-suave"> · confirmado {fechaHora(p.confirmado_en)}</span>}</span>
                    <AgregarPendiente pedidoId={p.id} rutas={rutasAbiertas} />
                  </li>
                ))}
              </ul>
            )}
            {(sinConf.count ?? 0) > 0 && (
              <p className="mt-4 rounded-lg bg-aviso p-3 text-sm text-aviso-texto">
                {sinConf.count} pedido(s) para esta fecha siguen <strong>sin confirmar</strong> y no entran al reparto.{" "}
                <Link className="underline" href={`/portal/pedidos?desde=${fecha}&hasta=${fecha}&confirmacion=pendiente&estado=SOLICITADO`}>Revisarlos</Link>
              </p>
            )}
          </section>
        </div>

        <aside className="space-y-6">
          <section className="rounded-xl border border-celeste-borde bg-white p-5">
            <h2 className="text-xl font-bold">Planificación</h2>
            <div className="mt-3"><BotonPlanificar fecha={fecha} /></div>
            <h3 className="mt-5 text-sm font-semibold">Últimas ejecuciones</h3>
            {ejecuciones.length === 0 ? <p className="text-sm text-marino-suave">Sin ejecuciones para esta fecha.</p> : (
              <ul className="mt-2 space-y-2 text-xs">
                {ejecuciones.map((e) => (
                  <li key={e.id} className="rounded-lg bg-celeste p-2">
                    <strong>{e.origen === "automatico" ? "Automática" : "Manual"}</strong> · {fechaHora(e.iniciada_en)} · {e.estado.replace("_", " ")}
                    <span className="block">{e.asignados} asignados · {e.sin_asignar} sin vehículo · {e.sin_confirmar} sin confirmar</span>
                    {e.observaciones?.map((o) => <span key={o} className="block text-aviso-texto">{o}</span>)}
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className="rounded-xl border border-celeste-borde bg-white p-5">
            <h2 className="text-xl font-bold">Nueva ruta</h2>
            <div className="mt-3"><CrearRuta fecha={fecha} vehiculos={vehiculosLibres} /></div>
          </section>
          <section className="rounded-xl border border-celeste-borde bg-white p-5 text-sm">
            <h2 className="text-xl font-bold">Orden de paradas</h2>
            {mapas ? (
              <p className="mt-2">Servicio de rutas configurado (OpenRouteService). En cada ruta puedes pedir el orden calculado por calles.</p>
            ) : (
              <p className="mt-2">Sin servicio de rutas: el sistema ordena por cercanía en línea recta desde el punto de salida (aproximado) y puedes reordenar a mano. Ver docs/OPERACION.md.</p>
            )}
          </section>
        </aside>
      </div>
    </>
  );
}
