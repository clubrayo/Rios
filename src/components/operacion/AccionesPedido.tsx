"use client";

import { useState } from "react";
import { leerCoordenadas } from "@/lib/portal/esquemas-operacion";
import { clp } from "@/lib/formato";
import { Mensajes, useAccion } from "./useAccion";

type Panel = null | "telefono" | "pago" | "reprogramar" | "anular" | "ubicacion" | "notas" | "ruta";

interface Props {
  id: string;
  estado: string;
  confirmado: boolean;
  medioPago: "transferencia" | "efectivo";
  pendientePago: number;
  notas: string | null;
  geoEstado: string;
  rutaActual: { id: string; numero: string } | null;
  rutasDeLaFecha: { id: string; numero: string; estado: string }[];
  mapasConfigurado: boolean;
}

export function AccionesPedido(p: Props) {
  const [panel, setPanel] = useState<Panel>(null);
  const { ejecutar, ocupado, error, aviso, setAviso, setError } = useAccion();
  const activo = p.estado === "SOLICITADO";
  const url = `/api/portal/pedidos/${p.id}`;

  async function enviar(cuerpo: Record<string, unknown>, ok: string) {
    const r = await ejecutar(url, cuerpo);
    if (r) {
      setPanel(null);
      setAviso(ok);
    }
  }

  const boton = (k: Exclude<Panel, null>, texto: string, primario = false) => (
    <button type="button" aria-expanded={panel === k} className={`boton ${primario ? "boton-primario" : "boton-secundario"}`} onClick={() => { setError(null); setPanel(panel === k ? null : k); }}>{texto}</button>
  );

  return (
    <div>
      <div className="flex flex-wrap gap-2">
        {activo && !p.confirmado && boton("telefono", "Confirmar por teléfono", true)}
        {p.pendientePago > 0 && p.estado !== "ANULADO" && boton("pago", "Registrar pago")}
        {activo && boton("reprogramar", "Cambiar fecha")}
        {activo && p.confirmado && !p.rutaActual && p.rutasDeLaFecha.length > 0 && boton("ruta", "Agregar a una ruta")}
        {activo && boton("ubicacion", "Ubicación")}
        {boton("notas", "Notas internas")}
        {activo && boton("anular", "Anular")}
      </div>

      {panel === "telefono" && (
        <form className="mt-4 space-y-3 rounded-xl bg-celeste p-4" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); void enviar({ accion: "confirmar_telefono", nota: f.get("nota") }, "Pedido confirmado por teléfono."); }}>
          <p className="text-sm">Registra la llamada solo si el cliente confirmó. El pago se gestiona aparte{p.medioPago === "efectivo" ? " (efectivo al entregar)" : ""}.</p>
          <label className="block text-sm font-semibold">Con quién hablaste y qué se acordó
            <textarea name="nota" required minLength={3} maxLength={500} rows={2} className="campo mt-1" placeholder="Ej.: Hablé con Ana a las 10:15, confirma entrega y pago en efectivo." />
          </label>
          <button className="boton boton-primario" disabled={ocupado}>Confirmar pedido</button>
        </form>
      )}

      {panel === "pago" && (
        <form className="mt-4 grid gap-3 rounded-xl bg-celeste p-4 sm:grid-cols-3" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); void enviar({ accion: "registrar_pago", monto: Number(String(f.get("monto")).replace(/\D/g, "")), medio: f.get("medio"), nota: f.get("nota") || undefined }, "Pago registrado."); }}>
          <label className="text-sm font-semibold">Monto recibido
            <input name="monto" required inputMode="numeric" defaultValue={p.pendientePago} className="campo mt-1" />
          </label>
          <label className="text-sm font-semibold">Medio
            <select name="medio" defaultValue={p.medioPago} className="campo mt-1"><option value="transferencia">Transferencia</option><option value="efectivo">Efectivo</option></select>
          </label>
          <label className="text-sm font-semibold">Nota (opcional)<input name="nota" maxLength={300} className="campo mt-1" /></label>
          <p className="text-xs text-marino-suave sm:col-span-3">Pendiente: {clp(p.pendientePago)}. Registra solo dinero efectivamente recibido o verificado en la cuenta.</p>
          <div className="sm:col-span-3"><button className="boton boton-primario" disabled={ocupado}>Registrar pago</button></div>
        </form>
      )}

      {panel === "reprogramar" && (
        <form className="mt-4 grid gap-3 rounded-xl bg-celeste p-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); void enviar({ accion: "reprogramar", fecha: f.get("fecha"), motivo: f.get("motivo") }, "Fecha cambiada. Si estaba en una ruta, se retiró de ella."); }}>
          <label className="text-sm font-semibold">Nueva fecha<input name="fecha" type="date" required className="campo mt-1" /></label>
          <label className="text-sm font-semibold">Motivo<input name="motivo" required minLength={3} maxLength={500} className="campo mt-1" /></label>
          <p className="text-xs text-marino-suave sm:col-span-2">Se valida contra el calendario (días de reparto, feriados y capacidad). La confirmación se conserva.</p>
          <div className="sm:col-span-2"><button className="boton boton-primario" disabled={ocupado}>Cambiar fecha</button></div>
        </form>
      )}

      {panel === "ruta" && (
        <form className="mt-4 flex flex-wrap items-end gap-3 rounded-xl bg-celeste p-4" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); void enviar({ accion: "agregar_a_ruta", rutaId: f.get("ruta") }, "Pedido agregado a la ruta."); }}>
          <label className="text-sm font-semibold">Ruta de esa fecha
            <select name="ruta" className="campo mt-1">{p.rutasDeLaFecha.map((r) => <option key={r.id} value={r.id}>{r.numero} ({r.estado === "en_reparto" ? "en reparto" : "planificada"})</option>)}</select>
          </label>
          <button className="boton boton-primario" disabled={ocupado}>Agregar</button>
        </form>
      )}

      {panel === "ubicacion" && (
        <div className="mt-4 space-y-4 rounded-xl bg-celeste p-4">
          {p.mapasConfigurado && (
            <div>
              <button type="button" className="boton boton-secundario" disabled={ocupado} onClick={async () => {
                const r = await ejecutar<{ resultado: { ubicado: boolean; etiqueta?: string } }>(url, { accion: "geocodificar" });
                if (r) setAviso(r.resultado.ubicado ? `Ubicada: ${r.resultado.etiqueta ?? ""}. Revisa que corresponda.` : "El servicio de mapas no encontró la dirección con precisión: quedó marcada como no localizable para revisión.");
              }}>Buscar con el servicio de mapas</button>
            </div>
          )}
          <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const c = leerCoordenadas(String(f.get("coord") ?? ""));
            if (!c) return setError("Pega las coordenadas como “-33.4489, -70.6693” (en Google Maps: clic derecho sobre el punto).");
            void enviar({ accion: "ubicacion", ...c, detalle: "Ingresada manualmente" }, "Ubicación guardada.");
          }}>
            <label className="text-sm font-semibold">Coordenadas (latitud, longitud)<input name="coord" className="campo mt-1 w-72" placeholder="-33.4489, -70.6693" /></label>
            <button className="boton boton-primario" disabled={ocupado}>Guardar ubicación</button>
          </form>
          <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); void enviar({ accion: "no_localizable", detalle: f.get("detalle") }, "Marcada como no localizable."); }}>
            <label className="text-sm font-semibold">No se puede ubicar: qué falta<input name="detalle" required minLength={3} className="campo mt-1 w-72" placeholder="Ej.: falta número de casa" /></label>
            <button className="boton boton-secundario" disabled={ocupado}>Marcar no localizable</button>
          </form>
        </div>
      )}

      {panel === "notas" && (
        <form className="mt-4 space-y-3 rounded-xl bg-celeste p-4" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); void enviar({ accion: "notas", notas: f.get("notas") ?? "" }, "Notas guardadas."); }}>
          <label className="block text-sm font-semibold">Notas internas (las ve el repartidor asignado)
            <textarea name="notas" defaultValue={p.notas ?? ""} maxLength={2000} rows={3} className="campo mt-1" />
          </label>
          <button className="boton boton-primario" disabled={ocupado}>Guardar notas</button>
        </form>
      )}

      {panel === "anular" && (
        <form className="mt-4 space-y-3 rounded-xl bg-error-fondo p-4" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); if (!window.confirm("¿Anular este pedido? Se retira de cualquier reparto pendiente.")) return; void enviar({ accion: "anular", motivo: f.get("motivo") }, "Pedido anulado."); }}>
          <label className="block text-sm font-semibold">Motivo de la anulación
            <input name="motivo" required minLength={3} maxLength={500} className="campo mt-1" />
          </label>
          <button className="boton bg-error text-white" disabled={ocupado}>Anular pedido</button>
        </form>
      )}
      <Mensajes error={error} aviso={aviso} />
    </div>
  );
}

export function RevisarComprobante({ id, montoSugerido }: { id: string; montoSugerido: number }) {
  const { ejecutar, ocupado, error } = useAccion();
  const [rechazar, setRechazar] = useState(false);
  return (
    <form className="mt-2 flex flex-wrap items-end gap-2" onSubmit={async (e) => {
      e.preventDefault();
      const f = new FormData(e.currentTarget);
      if (rechazar) await ejecutar(`/api/portal/comprobantes/${id}`, { aprobar: false, nota: f.get("nota") });
      else await ejecutar(`/api/portal/comprobantes/${id}`, { aprobar: true, monto: Number(String(f.get("monto")).replace(/\D/g, "")), nota: f.get("nota") || undefined });
    }}>
      {!rechazar && (
        <label className="text-xs font-semibold">Monto verificado en la cuenta
          <input name="monto" required inputMode="numeric" defaultValue={montoSugerido} className="campo mt-1 w-36" />
        </label>
      )}
      <label className="text-xs font-semibold">{rechazar ? "Motivo del rechazo" : "Nota (opcional)"}
        <input name="nota" required={rechazar} minLength={rechazar ? 3 : 0} maxLength={500} className="campo mt-1 w-56" />
      </label>
      <button className={`boton ${rechazar ? "bg-error text-white" : "boton-primario"}`} disabled={ocupado}>{rechazar ? "Rechazar" : "Aprobar y confirmar"}</button>
      <button type="button" className="text-sm underline" onClick={() => setRechazar(!rechazar)}>{rechazar ? "Volver a aprobar" : "Rechazar en su lugar"}</button>
      <Mensajes error={error} />
    </form>
  );
}

export function RevertirCierre({ id }: { id: string }) {
  const { ejecutar, ocupado, error } = useAccion();
  const [abierto, setAbierto] = useState(false);
  if (!abierto) return <button type="button" className="text-sm text-agua underline" onClick={() => setAbierto(true)}>Corregir este cierre</button>;
  return (
    <form className="mt-2 flex flex-wrap items-end gap-2" onSubmit={async (e) => {
      e.preventDefault();
      const f = new FormData(e.currentTarget);
      if (!window.confirm("¿Revertir este cierre? El pedido volverá a quedar pendiente para esa fecha. Queda registrado quién lo corrigió.")) return;
      await ejecutar(`/api/portal/reparto/intentos/${id}`, { motivo: f.get("motivo") });
    }}>
      <label className="text-xs font-semibold">Motivo de la corrección<input name="motivo" required minLength={3} maxLength={500} className="campo mt-1 w-64" /></label>
      <button className="boton boton-secundario" disabled={ocupado}>Revertir cierre</button>
      <Mensajes error={error} />
    </form>
  );
}
