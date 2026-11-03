import type { Metadata } from "next";
import Link from "next/link";
import { paginaVendedor } from "@/lib/auth/servidor";
import { configComisiones, datosComisiones, miFichaVendedor } from "@/lib/ventas/repo";
import { leerFiltrosVentas } from "@/lib/ventas/filtros";
import { ETIQUETA_BASE, resumir } from "@/lib/ventas/periodos";
import { Titulo } from "@/components/portal/ui";
import { FiltroTablero, TableroComisiones } from "@/components/ventas/TableroComisiones";

export const metadata: Metadata = { title: "Mi tablero" };

export default async function TableroVendedor({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const a = await paginaVendedor("/ventas");
  if ("noConfigurado" in a) return null;
  // El vendedor de la URL se ignora: la vista siempre es la de la sesión (y la base lo exige con RLS).
  const f = { ...leerFiltrosVentas(await searchParams), vendedorId: undefined };
  const [yo, cfg, datos] = await Promise.all([miFichaVendedor(a.supabase), configComisiones(a.supabase), datosComisiones(a.supabase, f)]);
  const r = resumir(datos.comisiones, datos.movimientos, f);
  return (
    <>
      <Titulo accion={<Link href="/ventas/nuevo" className="boton boton-primario">Nuevo pedido</Link>}>Hola{yo ? `, ${yo.nombre.split(" ")[0]}` : ""}</Titulo>
      {cfg && (
        <p className="mb-6 rounded-xl border border-celeste-borde bg-white p-4 text-sm">
          Comisión vigente: <strong>{(cfg.tasa * 100).toLocaleString("es-CL")} %</strong> sobre el {ETIQUETA_BASE[cfg.base] ?? cfg.base} de cada pedido que ingresas.
          Es <strong>estimada</strong> al cargar el pedido y <strong>ganada</strong> cuando se entrega y se paga completo; un pedido anulado no suma.
          {!cfg.baseConfirmada && <span className="block text-aviso-texto">La base de cálculo está pendiente de confirmación por Mauricio.</span>}
        </p>
      )}
      <FiltroTablero f={f} accion="/ventas" />
      <TableroComisiones r={r} f={f} />
    </>
  );
}
