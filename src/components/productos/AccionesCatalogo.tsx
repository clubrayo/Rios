"use client";

import { useState } from "react";
import { Mensajes, useAccion } from "@/components/operacion/useAccion";

/** Habilitar / deshabilitar. Deshabilitar no borra: el producto sigue en los pedidos y cotizaciones anteriores. */
export function BotonEstadoProducto({ id, activo, nombre }: { id: string; activo: boolean; nombre: string }) {
  const { ejecutar, ocupado, error } = useAccion();
  return (
    <div>
      <button
        type="button"
        className={activo ? "boton boton-secundario" : "boton boton-primario"}
        disabled={ocupado}
        onClick={async () => {
          const msg = activo
            ? `¿Deshabilitar «${nombre}»? Dejará de ofrecerse en todos los canales. Los pedidos y cotizaciones anteriores no cambian.`
            : `¿Habilitar «${nombre}»? Se ofrecerá solo en los canales marcados.`;
          if (!window.confirm(msg)) return;
          await ejecutar(`/api/portal/productos/${id}/estado`, { activo: !activo });
        }}
      >
        {ocupado ? "Guardando…" : activo ? "Deshabilitar" : "Habilitar"}
      </button>
      <Mensajes error={error} />
    </div>
  );
}

interface Categoria { codigo: string; nombre: string; cuentaMinimo: boolean; activa: boolean; orden: number }

/** Una categoría existente (editable salvo el código) o una nueva (categoria = null). */
export function FormularioCategoria({ categoria }: { categoria: Categoria | null }) {
  const { ejecutar, ocupado, error, aviso, setAviso } = useAccion();
  const [abierta, setAbierta] = useState(false);
  const nueva = categoria === null;
  if (nueva && !abierta) {
    return <button type="button" className="boton boton-secundario" onClick={() => setAbierta(true)}>Nueva categoría</button>;
  }
  return (
    <form
      className="grid items-end gap-3 border-b border-celeste-borde py-3 sm:grid-cols-[minmax(0,10rem)_minmax(0,1fr)_auto_auto_6rem_auto]"
      onSubmit={async (e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const r = await ejecutar("/api/portal/categorias", {
          codigo: nueva ? String(f.get("codigo") ?? "").trim().toLowerCase() : categoria.codigo,
          nombre: String(f.get("nombre") ?? "").trim(),
          cuentaMinimo: f.get("cuentaMinimo") === "on",
          activa: f.get("activa") === "on",
          orden: Number(f.get("orden") || 0),
        });
        if (r) {
          setAviso("Guardada.");
          if (nueva) { e.currentTarget?.reset(); setAbierta(false); }
        }
      }}
    >
      <label className="text-xs font-semibold">Código
        {nueva
          ? <input name="codigo" required maxLength={30} placeholder="ej.: botellas" className="campo mt-1" />
          : <input value={categoria.codigo} readOnly className="campo mt-1 bg-slate-50" />}
      </label>
      <label className="text-xs font-semibold">Nombre<input name="nombre" required maxLength={60} defaultValue={categoria?.nombre ?? ""} className="campo mt-1" /></label>
      <label className="flex items-center gap-1.5 text-xs"><input type="checkbox" name="cuentaMinimo" defaultChecked={categoria?.cuentaMinimo ?? false} className="h-4 w-4 accent-agua" /> Cuenta para el mínimo de bidones</label>
      <label className="flex items-center gap-1.5 text-xs"><input type="checkbox" name="activa" defaultChecked={categoria?.activa ?? true} className="h-4 w-4 accent-agua" /> Activa</label>
      <label className="text-xs font-semibold">Orden<input name="orden" inputMode="numeric" defaultValue={categoria?.orden ?? 0} className="campo mt-1" /></label>
      <div className="flex items-center gap-2">
        <button className="boton boton-secundario" disabled={ocupado}>{nueva ? "Crear" : "Guardar"}</button>
        {nueva && <button type="button" className="boton boton-secundario" onClick={() => setAbierta(false)}>Cancelar</button>}
      </div>
      <div className="sm:col-span-6"><Mensajes error={error} aviso={aviso} /></div>
    </form>
  );
}
