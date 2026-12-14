"use client";

import { Mensajes, useAccion } from "./useAccion";

interface Props {
  cotizacionId: string;
  /** Fecha cotizada (si la cotización la indicó) para proponerla. */
  fechaSugerida: string | null;
  /** Lo que la cotización ya trae; si falta, Mauricio lo completa. */
  direccion: string | null;
  telefono: string | null;
}

/** Crea el pedido de reparto de una cotización aceptada que quedó por programar. */
export function ProgramarPedidoEmpresa({ cotizacionId, fechaSugerida, direccion, telefono }: Props) {
  const { ejecutar, ocupado, error, aviso, setAviso } = useAccion();
  return (
    <form
      className="mt-3 grid gap-3 sm:grid-cols-3"
      onSubmit={async (e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const cuerpo: Record<string, string> = { fecha: String(f.get("fecha") ?? "") };
        const tel = String(f.get("telefono") ?? "").trim();
        const dir = String(f.get("direccion") ?? "").trim();
        if (tel) cuerpo.telefono = tel;
        if (dir) cuerpo.direccion = dir;
        const r = await ejecutar<{ pedido: { numero: string } }>(`/api/portal/cotizaciones/${cotizacionId}/pedido`, cuerpo);
        if (r) setAviso(`Pedido ${r.pedido.numero} creado. Entra al reparto de esa fecha.`);
      }}
    >
      <label className="text-sm font-semibold">Fecha de entrega
        <input name="fecha" type="date" required defaultValue={fechaSugerida ?? ""} className="campo mt-1" />
      </label>
      <label className="text-sm font-semibold">Teléfono de contacto
        <input name="telefono" type="tel" maxLength={30} placeholder={telefono ?? "+56 9 …"} className="campo mt-1" />
        <span className="mt-1 block text-xs font-normal text-marino-suave">{telefono ? "Vacío = el de la cotización." : "La cotización no trae teléfono."}</span>
      </label>
      <label className="text-sm font-semibold">Dirección de entrega
        <input name="direccion" maxLength={200} placeholder={direccion ?? "Calle, número, oficina"} className="campo mt-1" />
        <span className="mt-1 block text-xs font-normal text-marino-suave">{direccion ? "Vacío = la de la cotización." : "La cotización no trae dirección."}</span>
      </label>
      <div className="sm:col-span-3">
        <button className="boton boton-primario" disabled={ocupado}>{ocupado ? "Creando…" : "Crear pedido de reparto"}</button>
        <Mensajes error={error} aviso={aviso} />
      </div>
    </form>
  );
}
