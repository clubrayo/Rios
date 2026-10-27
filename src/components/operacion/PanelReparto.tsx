"use client";

import { useState } from "react";
import { Mensajes, useAccion } from "./useAccion";

interface ResultadoPlan {
  estado: string;
  asignados?: number;
  sinAsignar?: number;
  sinConfirmar?: number;
  observaciones?: string[];
  motivo?: string;
}

export function BotonPlanificar({ fecha }: { fecha: string }) {
  const { ejecutar, ocupado, error } = useAccion();
  const [r, setR] = useState<ResultadoPlan | null>(null);
  return (
    <div>
      <button type="button" className="boton boton-primario" disabled={ocupado} onClick={async () => {
        const x = await ejecutar<{ resultado: ResultadoPlan }>("/api/portal/reparto/planificar", { fecha });
        if (x) setR(x.resultado);
      }}>{ocupado ? "Planificando…" : "Planificar ahora"}</button>
      <p className="mt-1 text-xs text-marino-suave">Es el mismo proceso de las 00:30. Repetirlo no duplica rutas ni paradas.</p>
      {r && (
        <div role="status" className="mt-3 rounded-lg bg-celeste p-3 text-sm">
          {r.estado === "omitida" ? <p>{r.motivo}</p> : (
            <>
              <p><strong>{r.asignados}</strong> pedido(s) asignados ahora · <strong>{r.sinAsignar}</strong> sin vehículo · <strong>{r.sinConfirmar}</strong> sin confirmar (no se incluyen).</p>
              {r.observaciones?.length ? <ul className="mt-1 list-disc pl-5">{r.observaciones.map((o) => <li key={o}>{o}</li>)}</ul> : null}
            </>
          )}
        </div>
      )}
      <Mensajes error={error} />
    </div>
  );
}

export function AgregarPendiente({ pedidoId, rutas }: { pedidoId: string; rutas: { id: string; numero: string; vehiculo: string }[] }) {
  const { ejecutar, ocupado, error } = useAccion();
  if (!rutas.length) return <span className="text-xs text-marino-suave">Crea una ruta para esta fecha</span>;
  return (
    <form className="flex flex-wrap items-center gap-2" onSubmit={async (e) => {
      e.preventDefault();
      const f = new FormData(e.currentTarget);
      await ejecutar(`/api/portal/pedidos/${pedidoId}`, { accion: "agregar_a_ruta", rutaId: f.get("ruta") });
    }}>
      <select name="ruta" className="campo h-9 min-h-0 w-auto py-1 text-sm" aria-label="Ruta">
        {rutas.map((r) => <option key={r.id} value={r.id}>{r.numero} · {r.vehiculo}</option>)}
      </select>
      <button className="boton boton-secundario min-h-0 py-1.5 text-sm" disabled={ocupado}>Agregar</button>
      <Mensajes error={error} />
    </form>
  );
}

export function CrearRuta({ fecha, vehiculos }: { fecha: string; vehiculos: { id: string; nombre: string }[] }) {
  const { ejecutar, ocupado, error } = useAccion();
  if (!vehiculos.length) return <p className="text-sm text-marino-suave">Todos los vehículos activos ya tienen ruta para esta fecha, o no hay vehículos. Revisa la flota.</p>;
  return (
    <form className="flex flex-wrap items-end gap-2" onSubmit={async (e) => {
      e.preventDefault();
      const f = new FormData(e.currentTarget);
      await ejecutar("/api/portal/reparto/rutas", { fecha, vehiculoId: f.get("vehiculo") });
    }}>
      <label className="text-sm font-semibold">Vehículo
        <select name="vehiculo" className="campo mt-1">{vehiculos.map((v) => <option key={v.id} value={v.id}>{v.nombre}</option>)}</select>
      </label>
      <button className="boton boton-secundario" disabled={ocupado}>Crear ruta vacía</button>
      <Mensajes error={error} />
    </form>
  );
}
