"use client";

import { Mensajes, useAccion } from "./useAccion";

export interface VehiculoVista { id: string; nombre: string; patente: string | null; capacidad_unidades: number; repartidor_id: string | null; activo: boolean }
export interface RepartidorVista { id: string; nombre: string; telefono: string | null; activo: boolean; vinculado: boolean }

function datosVehiculo(f: FormData) {
  return {
    nombre: String(f.get("nombre") ?? "").trim(),
    patente: String(f.get("patente") ?? "").trim() || null,
    capacidadUnidades: Number(String(f.get("capacidad") ?? "").replace(",", ".")),
    repartidorId: String(f.get("repartidor") ?? "") || null,
    activo: f.get("activo") === "on",
  };
}

function CamposVehiculo({ v, repartidores }: { v?: VehiculoVista; repartidores: RepartidorVista[] }) {
  return (
    <>
      <label className="text-xs font-semibold">Nombre<input name="nombre" required maxLength={80} defaultValue={v?.nombre} placeholder="Ej.: Camioneta 1" className="campo mt-1" /></label>
      <label className="text-xs font-semibold">Patente<input name="patente" maxLength={12} defaultValue={v?.patente ?? ""} className="campo mt-1" /></label>
      <label className="text-xs font-semibold">Capacidad (u. de carga)<input name="capacidad" type="number" min={0.5} step="0.5" required defaultValue={v?.capacidad_unidades} className="campo mt-1" /></label>
      <label className="text-xs font-semibold">Repartidor habitual
        <select name="repartidor" defaultValue={v?.repartidor_id ?? ""} className="campo mt-1">
          <option value="">Sin asignar</option>
          {repartidores.filter((r) => r.activo).map((r) => <option key={r.id} value={r.id}>{r.nombre}</option>)}
        </select>
      </label>
      <label className="flex items-center gap-1.5 text-xs"><input type="checkbox" name="activo" defaultChecked={v?.activo ?? true} className="h-4 w-4 accent-agua" /> Activo</label>
    </>
  );
}

export function Vehiculos({ vehiculos, repartidores }: { vehiculos: VehiculoVista[]; repartidores: RepartidorVista[] }) {
  const { ejecutar, ocupado, error, aviso, setAviso } = useAccion();
  const fila = "grid items-end gap-3 border-b border-celeste-borde py-3 sm:grid-cols-3 lg:grid-cols-[repeat(5,minmax(0,1fr))_auto]";
  return (
    <section className="rounded-xl border border-celeste-borde bg-white p-5">
      <h2 className="text-xl font-bold">Vehículos</h2>
      <p className="mt-1 text-sm text-marino-suave">La planificación automática usa los vehículos activos que tienen repartidor. La capacidad se mide en unidades de carga (1 = un bidón de 20 L, configurable por producto).</p>
      {vehiculos.map((v) => (
        <form key={v.id} className={fila} onSubmit={async (e) => {
          e.preventDefault();
          if (await ejecutar(`/api/portal/flota/vehiculos/${v.id}`, datosVehiculo(new FormData(e.currentTarget)), "PUT")) setAviso(`${v.nombre}: guardado.`);
        }}>
          <CamposVehiculo v={v} repartidores={repartidores} />
          <button className="boton boton-secundario" disabled={ocupado}>Guardar</button>
        </form>
      ))}
      <form className={`${fila} border-b-0`} onSubmit={async (e) => {
        e.preventDefault();
        const form = e.currentTarget;
        if (await ejecutar("/api/portal/flota/vehiculos", datosVehiculo(new FormData(form)))) { form.reset(); setAviso("Vehículo agregado."); }
      }}>
        <CamposVehiculo repartidores={repartidores} />
        <button className="boton boton-primario" disabled={ocupado}>Agregar</button>
      </form>
      <Mensajes error={error} aviso={aviso} />
    </section>
  );
}

export function Repartidores({ repartidores }: { repartidores: RepartidorVista[] }) {
  const { ejecutar, ocupado, error, aviso, setAviso } = useAccion();
  const datos = (f: FormData) => ({ nombre: String(f.get("nombre") ?? "").trim(), telefono: String(f.get("telefono") ?? "").trim() || null, activo: f.get("activo") === "on" });
  return (
    <section className="rounded-xl border border-celeste-borde bg-white p-5">
      <h2 className="text-xl font-bold">Repartidores</h2>
      <p className="mt-1 text-sm text-marino-suave">
        Para darle acceso al celular: el repartidor crea su cuenta en <strong>/registro</strong> con su correo y tú la vinculas aquí. Solo ve sus rutas y no puede anular ni corregir cierres. Desactivarlo le quita el acceso de inmediato.
      </p>
      {repartidores.map((r) => (
        <div key={r.id} className="border-b border-celeste-borde py-3">
          <form className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto_auto]" onSubmit={async (e) => {
            e.preventDefault();
            if (await ejecutar(`/api/portal/flota/repartidores/${r.id}`, datos(new FormData(e.currentTarget)), "PUT")) setAviso(`${r.nombre}: guardado.`);
          }}>
            <label className="text-xs font-semibold">Nombre<input name="nombre" required minLength={2} maxLength={120} defaultValue={r.nombre} className="campo mt-1" /></label>
            <label className="text-xs font-semibold">Teléfono<input name="telefono" maxLength={30} defaultValue={r.telefono ?? ""} className="campo mt-1" /></label>
            <label className="flex items-center gap-1.5 text-xs"><input type="checkbox" name="activo" defaultChecked={r.activo} className="h-4 w-4 accent-agua" /> Activo</label>
            <button className="boton boton-secundario" disabled={ocupado}>Guardar</button>
          </form>
          {r.vinculado ? <p className="mt-2 text-xs text-hoja">Cuenta vinculada: puede entrar a /reparto.</p> : (
            <form className="mt-2 flex flex-wrap items-end gap-2" onSubmit={async (e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              if (await ejecutar(`/api/portal/flota/repartidores/${r.id}/vincular`, { correo: f.get("correo") })) setAviso(`${r.nombre}: cuenta vinculada.`);
            }}>
              <label className="text-xs font-semibold">Correo de su cuenta<input name="correo" type="email" required className="campo mt-1 w-64" /></label>
              <button className="boton boton-secundario" disabled={ocupado}>Vincular cuenta</button>
            </form>
          )}
        </div>
      ))}
      <form className="mt-3 grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]" onSubmit={async (e) => {
        e.preventDefault();
        const form = e.currentTarget;
        if (await ejecutar("/api/portal/flota/repartidores", { ...datos(new FormData(form)), activo: true })) { form.reset(); setAviso("Repartidor agregado."); }
      }}>
        <label className="text-xs font-semibold">Nombre<input name="nombre" required minLength={2} maxLength={120} className="campo mt-1" /></label>
        <label className="text-xs font-semibold">Teléfono<input name="telefono" maxLength={30} className="campo mt-1" /></label>
        <button className="boton boton-primario" disabled={ocupado}>Agregar repartidor</button>
      </form>
      <Mensajes error={error} aviso={aviso} />
    </section>
  );
}
