import type { Metadata } from "next";
import Link from "next/link";
import { paginaPropietario } from "@/lib/auth/servidor";
import { listarCotizaciones } from "@/lib/portal/repo";
import { TablaCotizaciones } from "@/components/portal/TablaCotizaciones";
import { ESTADOS, Titulo } from "@/components/portal/ui";
import type { EstadoCotizacion } from "@/lib/cotizacion-formal/tipos";

export const metadata: Metadata = { title: "Cotizaciones" };

export default async function Cotizaciones({ searchParams }: { searchParams: Promise<{ estado?: string }> }) {
  const a = await paginaPropietario("/portal/cotizaciones");
  if ("noConfigurado" in a) return null;
  const pedido = (await searchParams).estado;
  const estado = pedido && pedido in ESTADOS ? (pedido as EstadoCotizacion) : undefined;
  await a.supabase.rpc("marcar_cotizaciones_vencidas");
  const filas = await listarCotizaciones(a.supabase, { estado, limite: 200 });
  const filtros: [string, string][] = [["", "Todas"], ...Object.entries(ESTADOS).map(([k, v]) => [k, v.texto] as [string, string])];
  return (
    <>
      <Titulo accion={<Link href="/portal/clientes" className="boton boton-primario">Nueva cotización</Link>}>Cotizaciones</Titulo>
      <nav aria-label="Filtrar por estado" className="mb-4 flex flex-wrap gap-2">
        {filtros.map(([k, t]) => (
          <Link key={k} href={k ? `/portal/cotizaciones?estado=${k}` : "/portal/cotizaciones"} aria-current={(estado ?? "") === k ? "page" : undefined}
            className={`rounded-full px-3 py-1 text-sm ring-1 ring-inset ${(estado ?? "") === k ? "bg-marino text-white ring-marino" : "bg-white ring-celeste-borde hover:ring-agua"}`}>{t}</Link>
        ))}
      </nav>
      <p className="mb-3 text-sm text-marino-suave">Para crear una cotización, busca o crea el cliente y presiona “Nueva cotización”.</p>
      <TablaCotizaciones filas={filas} />
    </>
  );
}
