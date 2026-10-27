import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { paginaPropietario } from "@/lib/auth/servidor";
import { UUID } from "@/lib/portal/api";
import { ErrorDatos } from "@/lib/portal/repo";
import { cargarManifiesto, listarRutas } from "@/lib/reparto/repo";
import { configMapas } from "@/lib/reparto/mapas/ors";
import { AVISO_MANIFIESTO } from "@/lib/reparto/manifiesto";
import { fechaLarga } from "@/lib/formato";
import { EditorRuta } from "@/components/operacion/EditorRuta";

export const metadata: Metadata = { title: "Manifiesto" };

export default async function Ruta({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const a = await paginaPropietario(`/portal/reparto/${id}`);
  if ("noConfigurado" in a) return null;
  if (!UUID.test(id)) notFound();
  let m;
  try {
    m = await cargarManifiesto(a.supabase, id);
  } catch (e) {
    if (e instanceof ErrorDatos && e.estado === 404) notFound();
    throw e;
  }
  const [rutas, reps] = await Promise.all([
    listarRutas(a.supabase, m.ruta.fecha, m.ruta.fecha),
    a.supabase.from("repartidores").select("id, nombre").eq("activo", true).order("nombre"),
  ]);
  const otras = rutas.filter((r) => r.id !== id && (r.estado === "planificada" || r.estado === "en_reparto")).map((r) => ({ id: r.id, numero: r.numero, vehiculo: r.vehiculo }));
  return (
    <>
      <p className="text-sm"><Link href={`/portal/reparto?fecha=${m.ruta.fecha}`} className="text-agua underline">← Reparto del {fechaLarga(m.ruta.fecha)}</Link></p>
      <h1 className="mt-2 text-3xl font-bold sm:text-4xl">Manifiesto {m.ruta.numero}</h1>
      <p className="mt-1 mb-6 text-sm text-marino-suave">{fechaLarga(m.ruta.fecha)} · {AVISO_MANIFIESTO}</p>
      <EditorRuta m={m} otrasRutas={otras} repartidores={(reps.data ?? []) as { id: string; nombre: string }[]} mapasConfigurado={configMapas() !== null} />
    </>
  );
}
