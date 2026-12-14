import Link from "next/link";
import { clp } from "@/lib/formato";
import { fechaCorta, fechaHora } from "@/components/portal/ui";
import { ETIQUETA_ESTADO, type EstadoPedido } from "@/lib/domicilio/tipos";
import { AGRUPACIONES, ETIQUETA_COMISION, ETIQUETA_MOVIMIENTO, fechaLocal, type Agrupacion, type Resumen } from "@/lib/ventas/periodos";

/** Montos negativos (reversas) con signo legible: −$1.681 */
const signo = (n: number) => (n < 0 ? `−\u2060${clp(-n)}` : clp(n));
const pct = (t: number) => `${(t * 100).toLocaleString("es-CL", { maximumFractionDigits: 2 })} %`;

function ChipComision({ e }: { e: "estimada" | "ganada" | "anulada" }) {
  const c = e === "ganada" ? "bg-green-50 text-green-800 ring-green-300" : e === "anulada" ? "bg-slate-100 text-slate-600 ring-slate-300 line-through" : "bg-amber-50 text-amber-800 ring-amber-300";
  return <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ring-inset ${c}`}>{ETIQUETA_COMISION[e]}</span>;
}

export interface FiltrosTablero {
  agrupacion: Agrupacion;
  desde: string;
  hasta: string;
  vendedorId?: string;
}

/** Filtro de período (y vendedor en la vista de Mauricio). Formulario GET: la URL se puede guardar o compartir. */
export function FiltroTablero({ f, accion, vendedores }: { f: FiltrosTablero; accion: string; vendedores?: { id: string; nombre: string }[] }) {
  return (
    <form action={accion} className="mb-6 grid gap-3 rounded-xl border border-celeste-borde bg-white p-4 sm:grid-cols-2 lg:grid-cols-5" role="search">
      {vendedores && (
        <label className="text-sm font-semibold">Vendedor
          <select name="vendedor" defaultValue={f.vendedorId ?? ""} className="campo mt-1">
            <option value="">Todos</option>
            {vendedores.map((v) => <option key={v.id} value={v.id}>{v.nombre}</option>)}
          </select>
        </label>
      )}
      <label className="text-sm font-semibold">Resumen
        <select name="agrupar" defaultValue={f.agrupacion} className="campo mt-1">
          {Object.entries(AGRUPACIONES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </label>
      <label className="text-sm font-semibold">Desde<input type="date" name="desde" defaultValue={f.desde} className="campo mt-1" /></label>
      <label className="text-sm font-semibold">Hasta<input type="date" name="hasta" defaultValue={f.hasta} className="campo mt-1" /></label>
      <div className="flex items-end gap-2">
        <button className="boton boton-primario">Ver</button>
        <Link href={accion} className="boton boton-secundario">Mes actual</Link>
      </div>
    </form>
  );
}

/** Indicadores, resumen por período y detalle por pedido y por movimiento. */
export function TableroComisiones({ r, f, mostrarVendedor = false }: { r: Resumen; f: FiltrosTablero; mostrarVendedor?: boolean }) {
  const t = r.total;
  const tarjetas = [
    { texto: "Pedidos cargados", valor: String(t.pedidos), nota: t.anulados ? `${t.anulados} anulado(s)` : "por fecha de carga" },
    { texto: "Monto de pedidos", valor: clp(t.montoPedidos), nota: "IVA incluido, sin anulados" },
    { texto: "Comisión estimada", valor: clp(t.estimada), nota: "por fecha de carga" },
    { texto: "Comisión ganada", valor: signo(t.ganadaNeta), nota: t.reversas ? `incluye reversas por ${signo(t.reversas)}` : "por fecha de reconocimiento" },
  ];
  return (
    <div className="space-y-8">
      <ul className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tarjetas.map((x) => (
          <li key={x.texto} className="rounded-xl border border-celeste-borde bg-white p-4">
            <span className="block font-display text-2xl font-bold tabular-nums sm:text-3xl">{x.valor}</span>
            <span className="block text-sm font-semibold">{x.texto}</span>
            <span className="block text-xs text-marino-suave">{x.nota}</span>
          </li>
        ))}
      </ul>

      <section aria-labelledby="resumen-periodo">
        <h2 id="resumen-periodo" className="mb-1 text-2xl font-bold">{`Resumen ${AGRUPACIONES[f.agrupacion].toLowerCase()}`}</h2>
        <p className="mb-3 text-sm text-marino-suave">
          Del {fechaCorta(f.desde)} al {fechaCorta(f.hasta)}, hora de Chile. Pedidos y comisión estimada se agrupan por <strong>fecha de carga</strong>;
          la comisión ganada, por la <strong>fecha en que se reconoce</strong> (pedido entregado y pagado en su totalidad). Semanas de lunes a domingo.
        </p>
        {r.filas.length === 0 ? (
          <p className="rounded-xl bg-white p-6 text-marino-suave">Sin pedidos ni comisiones en este período.</p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-celeste-borde bg-white">
            <table className="w-full min-w-[48rem] text-sm">
              <thead className="bg-celeste text-left">
                <tr>
                  <th className="px-3 py-2">Período</th>
                  <th className="px-3 py-2 text-right">Pedidos</th>
                  <th className="px-3 py-2 text-right">Monto pedidos</th>
                  <th className="px-3 py-2 text-right">Base comisión</th>
                  <th className="px-3 py-2 text-right">Estimada</th>
                  <th className="px-3 py-2 text-right">Ganada</th>
                  <th className="px-3 py-2 text-right">Reversas</th>
                  <th className="px-3 py-2 text-right">Ganada neta</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-celeste-borde tabular-nums">
                {r.filas.map((x) => (
                  <tr key={x.periodo}>
                    <td className="px-3 py-2 whitespace-nowrap">{x.etiqueta}</td>
                    <td className="px-3 py-2 text-right">{x.pedidos}{x.anulados ? <span className="text-xs text-marino-suave"> ({x.anulados} anul.)</span> : null}</td>
                    <td className="px-3 py-2 text-right">{clp(x.montoPedidos)}</td>
                    <td className="px-3 py-2 text-right">{clp(x.baseComision)}</td>
                    <td className="px-3 py-2 text-right">{clp(x.estimada)}</td>
                    <td className="px-3 py-2 text-right">{clp(x.ganada)}</td>
                    <td className="px-3 py-2 text-right">{x.reversas ? signo(x.reversas) : "—"}</td>
                    <td className="px-3 py-2 text-right font-semibold">{signo(x.ganadaNeta)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t-2 border-marino/30 font-semibold tabular-nums">
                <tr>
                  <td className="px-3 py-2">Total</td>
                  <td className="px-3 py-2 text-right">{t.pedidos}</td>
                  <td className="px-3 py-2 text-right">{clp(t.montoPedidos)}</td>
                  <td className="px-3 py-2 text-right">{clp(t.baseComision)}</td>
                  <td className="px-3 py-2 text-right">{clp(t.estimada)}</td>
                  <td className="px-3 py-2 text-right">{clp(t.ganada)}</td>
                  <td className="px-3 py-2 text-right">{t.reversas ? signo(t.reversas) : "—"}</td>
                  <td className="px-3 py-2 text-right">{signo(t.ganadaNeta)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </section>

      <section aria-labelledby="detalle-pedidos">
        <h2 id="detalle-pedidos" className="mb-1 text-2xl font-bold">Pedidos cargados</h2>
        <p className="mb-3 text-sm text-marino-suave">Comisión de cada pedido con su tasa y base guardadas. La fecha de carga y la de reconocimiento permiten conciliar ambos totales.</p>
        {r.pedidos.length === 0 ? (
          <p className="rounded-xl bg-white p-6 text-marino-suave">No hay pedidos cargados en este período.</p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-celeste-borde bg-white">
            <table className="w-full min-w-[60rem] text-sm">
              <thead className="bg-celeste text-left">
                <tr>
                  <th className="px-3 py-2">Pedido</th>
                  {mostrarVendedor && <th className="px-3 py-2">Vendedor</th>}
                  <th className="px-3 py-2">Cargado</th>
                  <th className="px-3 py-2">Entrega</th>
                  <th className="px-3 py-2">Estado</th>
                  <th className="px-3 py-2 text-right">Monto</th>
                  <th className="px-3 py-2 text-right">Base</th>
                  <th className="px-3 py-2 text-right">Comisión</th>
                  <th className="px-3 py-2">Situación</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-celeste-borde">
                {r.pedidos.map((c) => (
                  <tr key={c.comisionId} className="align-top">
                    <td className="px-3 py-2 font-semibold">
                      {mostrarVendedor ? <Link href={`/portal/pedidos/${c.pedidoId}`} className="text-agua underline">{c.numero}</Link> : c.numero}
                      {c.ingresadoPor === "propietario" && <span className="block text-xs font-normal text-marino-suave">Ingresado por Mauricio</span>}
                    </td>
                    {mostrarVendedor && <td className="px-3 py-2">{c.vendedorNombre}</td>}
                    <td className="px-3 py-2 whitespace-nowrap">{fechaHora(c.creadoEn)}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{c.fechaProgramada ? fechaCorta(c.fechaProgramada) : "—"}</td>
                    <td className="px-3 py-2">{ETIQUETA_ESTADO[c.estadoPedido as EstadoPedido] ?? c.estadoPedido}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{clp(c.total)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{clp(c.baseMonto)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{clp(c.monto)}<span className="block text-xs text-marino-suave">{pct(c.tasa)}</span></td>
                    <td className="px-3 py-2">
                      <ChipComision e={c.estado} />
                      {c.ganadaEn && <span className="block text-xs text-marino-suave">Ganada el {fechaCorta(fechaLocal(c.ganadaEn))}</span>}
                      {c.anuladaEn && <span className="block text-xs text-marino-suave">Anulada el {fechaCorta(fechaLocal(c.anuladaEn))}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section aria-labelledby="detalle-ganadas">
        <h2 id="detalle-ganadas" className="mb-1 text-2xl font-bold">Comisión ganada y reversas</h2>
        <p className="mb-3 text-sm text-marino-suave">Cada reconocimiento y cada reversa en la fecha en que ocurrió. Su suma es la comisión ganada neta del período.</p>
        {r.movimientos.length === 0 ? (
          <p className="rounded-xl bg-white p-6 text-marino-suave">Sin comisiones ganadas en este período.</p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-celeste-borde bg-white">
            <table className="w-full min-w-[40rem] text-sm">
              <thead className="bg-celeste text-left">
                <tr>
                  <th className="px-3 py-2">Fecha</th>
                  <th className="px-3 py-2">Pedido</th>
                  <th className="px-3 py-2">Movimiento</th>
                  <th className="px-3 py-2">Motivo</th>
                  <th className="px-3 py-2 text-right">Efecto</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-celeste-borde">
                {r.movimientos.map((m) => (
                  <tr key={m.id}>
                    <td className="px-3 py-2 whitespace-nowrap">{fechaHora(m.creadoEn)}</td>
                    <td className="px-3 py-2">{m.numero}</td>
                    <td className="px-3 py-2">{ETIQUETA_MOVIMIENTO[m.tipo]}</td>
                    <td className="px-3 py-2">{m.motivo}</td>
                    <td className={`px-3 py-2 text-right tabular-nums ${m.efectoGanada < 0 ? "text-error" : ""}`}>{signo(m.efectoGanada)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
