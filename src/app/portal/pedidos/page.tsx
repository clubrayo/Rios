import type { Metadata } from "next";
import Link from "next/link";
import { paginaPropietario } from "@/lib/auth/servidor";
import { contarPendientes, cotizacionesPorProgramar, listarPedidos, pedidosFechaNoOperativa, type FiltrosPedidos } from "@/lib/domicilio/gestion";
import { ETIQUETA_ESTADO, ETIQUETA_PAGO, type EstadoPedido, type PagoEstado } from "@/lib/domicilio/tipos";
import { esFechaValida } from "@/lib/chile/fecha";
import { clp, telefonoChile } from "@/lib/formato";
import { Titulo, fechaCorta, fechaHora } from "@/components/portal/ui";
import { Chip, ChipConfirmacion, ChipEstado, ChipPago } from "@/components/operacion/etiquetas";
import { ProgramarPedidoEmpresa } from "@/components/operacion/ProgramarPedidoEmpresa";

export const metadata: Metadata = { title: "Pedidos a domicilio" };

type Params = Record<string, string | undefined>;

export default async function Pedidos({ searchParams }: { searchParams: Promise<Params> }) {
  const a = await paginaPropietario("/portal/pedidos");
  if ("noConfigurado" in a) return null;
  const p = await searchParams;
  const f: FiltrosPedidos = {
    desde: p.desde && esFechaValida(p.desde) ? p.desde : undefined,
    hasta: p.hasta && esFechaValida(p.hasta) ? p.hasta : undefined,
    estado: p.estado && p.estado in ETIQUETA_ESTADO ? (p.estado as EstadoPedido) : undefined,
    confirmacion: p.confirmacion === "pendiente" || p.confirmacion === "confirmado" ? p.confirmacion : undefined,
    pago: p.pago && p.pago in ETIQUETA_PAGO ? (p.pago as PagoEstado) : undefined,
    geo: p.geo === "pendiente" || p.geo === "no_localizable" || p.geo === "ubicado" ? p.geo : undefined,
    q: p.q?.slice(0, 60),
  };
  const [filas, n, noOperativos, porProgramar] = await Promise.all([listarPedidos(a.supabase, f), contarPendientes(a.supabase), pedidosFechaNoOperativa(a.supabase), cotizacionesPorProgramar(a.supabase)]);
  const rapidos = [
    { texto: "Por confirmar", n: n.porConfirmar, href: "/portal/pedidos?estado=SOLICITADO&confirmacion=pendiente" },
    { texto: "Comprobantes por revisar", n: n.enRevision, href: "/portal/pedidos?estado=SOLICITADO&pago=en_revision" },
    { texto: "Direcciones sin ubicar", n: n.sinUbicar, href: "/portal/pedidos?estado=SOLICITADO&geo=pendiente" },
  ];
  return (
    <>
      <Titulo accion={<span className="flex flex-wrap gap-2"><Link href="/portal/pedidos/nuevo" className="boton boton-primario">Nuevo pedido</Link><Link href="/domicilio" className="boton boton-secundario" target="_blank">Ver formulario público</Link></span>}>Pedidos a domicilio</Titulo>
      <ul className="mb-6 grid gap-3 sm:grid-cols-3">
        {rapidos.map((r) => (
          <li key={r.texto}>
            <Link href={r.href} className="block rounded-xl border border-celeste-borde bg-white p-4 hover:border-agua">
              <span className="font-display text-3xl font-bold tabular-nums">{r.n}</span>
              <span className="block text-sm text-marino-suave">{r.texto}</span>
            </Link>
          </li>
        ))}
      </ul>

      {noOperativos.length > 0 && (
        <section id="fechas-no-operativas" className="mb-6 rounded-xl border border-amber-300 bg-aviso p-4 text-aviso-texto" aria-labelledby="titulo-no-operativas">
          <h2 id="titulo-no-operativas" className="font-display text-xl font-bold">Revisar: {noOperativos.length} pedido(s) en días sin atención ni reparto</h2>
          <p className="mt-1 text-sm">Quedaron agendados para un sábado, domingo o feriado (por ejemplo, antes del cambio a lunes a viernes). La fecha <strong>no se cambió automáticamente</strong> y la planificación no los incluirá: abre cada pedido, coordina con el cliente y usa <em>Cambiar fecha</em>.</p>
          <ul className="mt-3 grid gap-2 text-sm sm:grid-cols-2 lg:grid-cols-3">
            {noOperativos.map((x) => (
              <li key={x.id} className="rounded-lg bg-white/70 px-3 py-2">
                <Link href={`/portal/pedidos/${x.id}`} className="font-semibold underline">{x.numero}</Link> · {fechaCorta(x.fecha_programada)}
                <span className="block text-xs">{x.motivo} · {x.solicitante_nombre}, {x.comuna}{x.confirmacion === "pendiente" ? " · por confirmar" : ""}{x.origen === "vendedor" ? " · de vendedor" : ""}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {porProgramar.length > 0 && (
        <section id="empresas-por-programar" className="mb-6 rounded-xl border border-celeste-borde bg-white p-4" aria-labelledby="titulo-por-programar">
          <h2 id="titulo-por-programar" className="font-display text-xl font-bold">Cotizaciones de empresa aceptadas por programar: {porProgramar.length}</h2>
          <p className="mt-1 text-sm text-marino-suave">Aún no tienen pedido de reparto porque la cotización no indicó fecha o le falta algún dato. Al crear el pedido queda confirmado y entra a la planificación de esa fecha.</p>
          <ul className="mt-3 divide-y divide-celeste-borde">
            {porProgramar.map((c) => (
              <li key={c.id} className="py-3">
                <p className="text-sm"><Link href={`/portal/cotizaciones/${c.id}`} className="font-semibold text-agua underline">{c.folio}{c.revision > 1 ? ` rev. ${c.revision}` : ""}</Link> · {c.cliente ?? "Cliente"} · {c.comuna ?? "sin comuna"} · {clp(c.total)}</p>
                <p className="text-xs text-aviso-texto">{c.motivo}</p>
                <ProgramarPedidoEmpresa cotizacionId={c.id} fechaSugerida={c.fecha_indicada ? c.fecha_cotizada : null} direccion={c.direccion} telefono={c.telefono} />
              </li>
            ))}
          </ul>
        </section>
      )}

      <form className="mb-6 grid gap-3 rounded-xl border border-celeste-borde bg-white p-4 sm:grid-cols-3 lg:grid-cols-7" role="search">
        <label className="text-sm font-semibold lg:col-span-2">Buscar
          <input name="q" defaultValue={f.q} className="campo mt-1" placeholder="Número, nombre, teléfono o dirección" />
        </label>
        <label className="text-sm font-semibold">Entrega desde<input type="date" name="desde" defaultValue={f.desde} className="campo mt-1" /></label>
        <label className="text-sm font-semibold">Hasta<input type="date" name="hasta" defaultValue={f.hasta} className="campo mt-1" /></label>
        <label className="text-sm font-semibold">Estado
          <select name="estado" defaultValue={f.estado ?? ""} className="campo mt-1">
            <option value="">Todos</option>
            {Object.entries(ETIQUETA_ESTADO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <label className="text-sm font-semibold">Confirmación
          <select name="confirmacion" defaultValue={f.confirmacion ?? ""} className="campo mt-1">
            <option value="">Todas</option><option value="pendiente">Por confirmar</option><option value="confirmado">Confirmados</option>
          </select>
        </label>
        <label className="text-sm font-semibold">Pago
          <select name="pago" defaultValue={f.pago ?? ""} className="campo mt-1">
            <option value="">Todos</option>
            {Object.entries(ETIQUETA_PAGO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <div className="flex items-end gap-2 sm:col-span-3 lg:col-span-7">
          <button className="boton boton-primario">Filtrar</button>
          <Link href="/portal/pedidos" className="boton boton-secundario">Limpiar</Link>
        </div>
      </form>

      {filas.length === 0 ? (
        <p className="rounded-xl bg-white p-6 text-marino-suave">No hay pedidos con esos filtros.</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-celeste-borde bg-white">
          <table className="w-full min-w-[56rem] text-sm">
            <thead className="bg-celeste text-left">
              <tr>
                <th className="px-3 py-2">Pedido</th>
                <th className="px-3 py-2">Entrega</th>
                <th className="px-3 py-2">Solicitante</th>
                <th className="px-3 py-2">Comuna</th>
                <th className="px-3 py-2 text-right">Total</th>
                <th className="px-3 py-2">Situación</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-celeste-borde">
              {filas.map((x) => (
                <tr key={x.id} className="align-top hover:bg-celeste/40">
                  <td className="px-3 py-2">
                    <Link href={`/portal/pedidos/${x.id}`} className="font-semibold text-agua underline">{x.numero}</Link>
                    <span className="block text-xs text-marino-suave">{fechaHora(x.creado_en)}</span>
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    {fechaCorta(x.fecha_programada)}
                    {x.fecha_programada !== x.fecha_solicitada && <span className="block text-xs text-marino-suave">pedida {fechaCorta(x.fecha_solicitada)}</span>}
                  </td>
                  <td className="px-3 py-2">
                    {x.solicitante_nombre}
                    <span className="block text-xs text-marino-suave">{telefonoChile(x.solicitante_telefono)}</span>
                    {x.destinatario_nombre !== x.solicitante_nombre && <span className="block text-xs">Recibe: {x.destinatario_nombre}</span>}
                  </td>
                  <td className="px-3 py-2">{x.comuna}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{clp(x.total)}</td>
                  <td className="px-3 py-2">
                    <div className="flex flex-wrap gap-1">
                      <ChipEstado e={x.estado} />
                      {x.estado === "SOLICITADO" && <ChipConfirmacion c={x.confirmacion} />}
                      <ChipPago e={x.pago_estado} />
                      {x.origen === "vendedor" && <Chip tono="indigo">Vendedor</Chip>}
                      {x.origen === "empresa" && <Chip tono="indigo">Empresa</Chip>}
                      {x.ruta ? <Chip tono="indigo">Ruta {x.ruta.numero}</Chip> : x.estado === "SOLICITADO" && x.confirmacion === "confirmado" && <Chip tono="ambar">Sin asignar</Chip>}
                      {x.geo_estado !== "ubicado" && x.estado === "SOLICITADO" && <Chip tono="rojo">{x.geo_estado === "no_localizable" ? "No localizable" : "Sin ubicar"}</Chip>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-3 text-xs text-marino-suave">Se muestran hasta 300 pedidos ordenados por fecha de entrega.</p>
    </>
  );
}
