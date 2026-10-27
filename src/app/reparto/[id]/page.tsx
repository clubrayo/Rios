import Link from "next/link";
import { notFound } from "next/navigation";
import { paginaRepartidor } from "@/lib/auth/servidor";
import { UUID } from "@/lib/portal/api";
import { ErrorDatos } from "@/lib/portal/repo";
import { cargarManifiesto } from "@/lib/reparto/repo";
import { AVISO_MANIFIESTO } from "@/lib/reparto/manifiesto";
import { clp, fechaLarga } from "@/lib/formato";
import { TarjetaParada } from "@/components/operacion/TarjetaParada";
import { CierreParada } from "@/components/operacion/CierreParada";
import { ChipRuta } from "@/components/operacion/etiquetas";

export default async function ManifiestoRepartidor({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const a = await paginaRepartidor(`/reparto/${id}`);
  if ("noConfigurado" in a) return null;
  if (!UUID.test(id)) notFound();
  let m;
  try {
    m = await cargarManifiesto(a.supabase, id); // RLS: una ruta ajena no existe para este usuario.
  } catch (e) {
    if (e instanceof ErrorDatos && e.estado === 404) notFound();
    throw e;
  }
  const enReparto = m.ruta.estado === "en_reparto";
  const pendientes = m.paradas.filter((p) => p.estado === "pendiente");
  const cerradas = m.paradas.filter((p) => p.estado !== "pendiente");
  return (
    <>
      <p className="text-sm"><Link href="/reparto" className="text-agua underline">← Mis rutas</Link></p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <h1 className="text-3xl font-bold">{m.ruta.numero}</h1>
        <ChipRuta e={m.ruta.estado} />
      </div>
      <p className="mt-1">{fechaLarga(m.ruta.fecha)} · {m.vehiculo?.nombre}{m.vehiculo?.patente && ` · ${m.vehiculo.patente}`}</p>

      <section className="mt-4 rounded-xl border border-celeste-borde bg-white p-4 text-sm">
        <h2 className="font-semibold">Carga del vehículo</h2>
        <ul className="mt-1">{m.carga.map((c) => <li key={c.sku}>{c.cantidad} × {c.nombre}{c.envasesARetirar ? ` · retirar ${c.envasesARetirar} envases` : ""}</li>)}</ul>
        <p className="mt-2">{m.resumen.pendientes} pendientes · {m.resumen.entregadas} entregadas · por cobrar {clp(m.resumen.porCobrar)}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <a className="boton boton-secundario" href={`/api/reparto/rutas/${m.ruta.id}/pdf`} target="_blank" rel="noopener noreferrer">Ver PDF</a>
          <a className="boton boton-secundario" href={`/api/reparto/rutas/${m.ruta.id}/pdf?descargar=1`}>Descargar PDF</a>
        </div>
      </section>

      {!enReparto && m.ruta.estado === "planificada" && (
        <p className="mt-4 rounded-lg bg-aviso p-3 text-sm text-aviso-texto">Esta ruta aún no se inicia. Podrás cerrar las paradas cuando Mauricio inicie el reparto.</p>
      )}

      <ol className="mt-6 space-y-4">
        {pendientes.map((pa) => (
          <li key={pa.id}>
            <TarjetaParada pa={pa} acciones={enReparto ? <CierreParada paradaId={pa.id} endpoint={`/api/reparto/paradas/${pa.id}`} montoPendiente={pa.pedido.montoPendiente} medioPago={pa.pedido.medioPago} /> : undefined} />
          </li>
        ))}
      </ol>
      {cerradas.length > 0 && (
        <>
          <h2 className="mt-8 mb-3 text-xl font-bold">Cerradas</h2>
          <ol className="space-y-3">{cerradas.map((pa) => <li key={pa.id}><TarjetaParada pa={pa} /></li>)}</ol>
          <p className="mt-3 text-xs text-marino-suave">Si te equivocaste en un cierre, avisa a Mauricio: solo él puede corregirlo.</p>
        </>
      )}
      <p className="mt-8 text-xs text-marino-suave">{AVISO_MANIFIESTO}</p>
    </>
  );
}
