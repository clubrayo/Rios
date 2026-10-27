import Link from "next/link";
import { paginaRepartidor } from "@/lib/auth/servidor";
import { aLocal, sumarDias } from "@/lib/chile/fecha";
import { fechaLarga } from "@/lib/formato";
import { listarRutas } from "@/lib/reparto/repo";
import { ChipRuta } from "@/components/operacion/etiquetas";

export default async function MisRutas() {
  const a = await paginaRepartidor("/reparto");
  if ("noConfigurado" in a) return null;
  const hoy = aLocal(new Date()).fecha;
  // RLS: solo devuelve las rutas asignadas a este repartidor.
  const rutas = await listarRutas(a.supabase, sumarDias(hoy, -7), sumarDias(hoy, 14));
  const proximas = rutas.filter((r) => r.fecha >= hoy && r.estado !== "cerrada");
  const anteriores = rutas.filter((r) => !(r.fecha >= hoy && r.estado !== "cerrada")).reverse();
  const Lista = ({ filas }: { filas: typeof rutas }) => (
    <ul className="space-y-3">
      {filas.map((r) => (
        <li key={r.id}>
          <Link href={`/reparto/${r.id}`} className="block rounded-xl border border-celeste-borde bg-white p-4 active:bg-celeste">
            <div className="flex items-center justify-between gap-2"><span className="font-display text-xl font-bold">{r.numero}</span><ChipRuta e={r.estado} /></div>
            <p className="mt-1">{fechaLarga(r.fecha)}{r.fecha === hoy && " · hoy"}</p>
            <p className="text-sm text-marino-suave">{r.vehiculo} · {r.pendientes} de {r.paradas} paradas pendientes</p>
          </Link>
        </li>
      ))}
    </ul>
  );
  return (
    <>
      <h1 className="text-3xl font-bold">Rutas asignadas</h1>
      <section className="mt-4">
        {proximas.length ? <Lista filas={proximas} /> : <p className="rounded-xl bg-white p-4 text-marino-suave">No tienes rutas pendientes.</p>}
      </section>
      {anteriores.length > 0 && (
        <section className="mt-8">
          <h2 className="mb-3 text-xl font-bold">Anteriores</h2>
          <Lista filas={anteriores} />
        </section>
      )}
    </>
  );
}
