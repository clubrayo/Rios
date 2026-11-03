import type { Metadata } from "next";
import { paginaPropietario } from "@/lib/auth/servidor";
import { configComisiones, datosComisiones, listarVendedores } from "@/lib/ventas/repo";
import { leerFiltrosVentas } from "@/lib/ventas/filtros";
import { porVendedor, resumir } from "@/lib/ventas/periodos";
import { clp } from "@/lib/formato";
import { Titulo } from "@/components/portal/ui";
import { FiltroTablero, TableroComisiones } from "@/components/ventas/TableroComisiones";
import { ConfigComision, GestionVendedores } from "@/components/ventas/GestionVendedores";

export const metadata: Metadata = { title: "Ventas y comisiones" };

/** Vista de Mauricio: pedidos y comisiones de todos los vendedores, con filtro por vendedor y período. */
export default async function VentasPortal({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const a = await paginaPropietario("/portal/ventas");
  if ("noConfigurado" in a) return null;
  const vendedores = await listarVendedores(a.supabase);
  const f0 = leerFiltrosVentas(await searchParams);
  const f = { ...f0, vendedorId: vendedores.some((v) => v.id === f0.vendedorId) ? f0.vendedorId : undefined };
  const [cfg, datos] = await Promise.all([configComisiones(a.supabase), datosComisiones(a.supabase, f)]);
  const r = resumir(datos.comisiones, datos.movimientos, f);
  const totales = f.vendedorId ? [] : porVendedor(datos.comisiones, datos.movimientos, f);
  return (
    <>
      <Titulo>Ventas y comisiones</Titulo>
      <FiltroTablero f={f} accion="/portal/ventas" vendedores={vendedores.map((v) => ({ id: v.id, nombre: v.nombre }))} />
      {totales.length > 1 && (
        <section className="mb-8" aria-labelledby="por-vendedor">
          <h2 id="por-vendedor" className="mb-3 text-2xl font-bold">Por vendedor</h2>
          <div className="overflow-x-auto rounded-xl border border-celeste-borde bg-white">
            <table className="w-full min-w-[40rem] text-sm">
              <thead className="bg-celeste text-left">
                <tr><th className="px-3 py-2">Vendedor</th><th className="px-3 py-2 text-right">Pedidos</th><th className="px-3 py-2 text-right">Monto pedidos</th><th className="px-3 py-2 text-right">Estimada</th><th className="px-3 py-2 text-right">Ganada neta</th></tr>
              </thead>
              <tbody className="divide-y divide-celeste-borde tabular-nums">
                {totales.map((t) => (
                  <tr key={t.vendedorId}>
                    <td className="px-3 py-2"><a className="text-agua underline" href={`/portal/ventas?vendedor=${t.vendedorId}&agrupar=${f.agrupacion}&desde=${f.desde}&hasta=${f.hasta}`}>{t.nombre}</a></td>
                    <td className="px-3 py-2 text-right">{t.pedidos}</td>
                    <td className="px-3 py-2 text-right">{clp(t.montoPedidos)}</td>
                    <td className="px-3 py-2 text-right">{clp(t.estimada)}</td>
                    <td className="px-3 py-2 text-right">{clp(t.ganadaNeta)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      <TableroComisiones r={r} f={f} mostrarVendedor />
      <div className="mt-10 grid gap-6 lg:grid-cols-2">
        <GestionVendedores vendedores={vendedores} />
        {cfg && <ConfigComision tasa={cfg.tasa} base={cfg.base} baseConfirmada={cfg.baseConfirmada} nota={cfg.nota} />}
      </div>
    </>
  );
}
