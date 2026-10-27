import type { Metadata } from "next";
import { paginaPropietario } from "@/lib/auth/servidor";
import { traducirError } from "@/lib/portal/repo";
import { Titulo } from "@/components/portal/ui";
import { Repartidores, Vehiculos, type RepartidorVista, type VehiculoVista } from "@/components/operacion/Flota";

export const metadata: Metadata = { title: "Flota" };

export default async function Flota() {
  const a = await paginaPropietario("/portal/flota");
  if ("noConfigurado" in a) return null;
  const [veh, rep] = await Promise.all([
    a.supabase.from("vehiculos").select("id, nombre, patente, capacidad_unidades, repartidor_id, activo").order("activo", { ascending: false }).order("nombre"),
    a.supabase.from("repartidores").select("id, nombre, telefono, activo, user_id").order("activo", { ascending: false }).order("nombre"),
  ]);
  for (const r of [veh, rep]) {
    const e = traducirError(r.error);
    if (e) throw e;
  }
  const repartidores: RepartidorVista[] = (rep.data ?? []).map((r: { id: string; nombre: string; telefono: string | null; activo: boolean; user_id: string | null }) => ({
    id: r.id, nombre: r.nombre, telefono: r.telefono, activo: r.activo, vinculado: r.user_id !== null,
  }));
  return (
    <>
      <Titulo>Flota</Titulo>
      <div className="space-y-6">
        <Repartidores repartidores={repartidores} />
        <Vehiculos vehiculos={(veh.data ?? []).map((v: VehiculoVista) => ({ ...v, capacidad_unidades: Number(v.capacidad_unidades) }))} repartidores={repartidores} />
      </div>
    </>
  );
}
