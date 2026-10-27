"use client";

import { useMemo, useState } from "react";
import type { Manifiesto } from "@/lib/reparto/manifiesto";
import { ETIQUETA_ORDEN } from "@/lib/reparto/manifiesto";
import { clp } from "@/lib/formato";
import { TarjetaParada } from "./TarjetaParada";
import { CierreParada } from "./CierreParada";
import { ChipRuta } from "./etiquetas";
import { Mensajes, useAccion } from "./useAccion";

interface Props {
  m: Manifiesto;
  otrasRutas: { id: string; numero: string; vehiculo: string }[];
  repartidores: { id: string; nombre: string }[];
  mapasConfigurado: boolean;
}

export function EditorRuta({ m, otrasRutas, repartidores, mapasConfigurado }: Props) {
  const { ejecutar, ocupado, error, aviso, setAviso } = useAccion();
  const pendientesIniciales = useMemo(() => m.paradas.filter((p) => p.estado === "pendiente").map((p) => p.id), [m.paradas]);
  const [orden, setOrden] = useState<string[]>(pendientesIniciales);
  const [clavePend, setClavePend] = useState(pendientesIniciales.join());
  // Si el servidor trae otro conjunto de paradas (tras una acción), se reinicia el orden local.
  if (clavePend !== pendientesIniciales.join()) {
    setClavePend(pendientesIniciales.join());
    setOrden(pendientesIniciales);
  }
  const cambiado = orden.join() !== pendientesIniciales.join();
  const abierta = m.ruta.estado === "planificada" || m.ruta.estado === "en_reparto";
  const porId = new Map(m.paradas.map((p) => [p.id, p]));
  const cerradas = m.paradas.filter((p) => p.estado !== "pendiente");
  const url = `/api/portal/reparto/rutas/${m.ruta.id}`;

  const mover = (i: number, d: -1 | 1) => setOrden((o) => {
    const j = i + d;
    if (j < 0 || j >= o.length) return o;
    const c = [...o];
    [c[i], c[j]] = [c[j]!, c[i]!];
    return c;
  });

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-celeste-borde bg-white p-5">
        <div className="flex flex-wrap items-center gap-3">
          <ChipRuta e={m.ruta.estado} />
          <span className="text-sm">{m.vehiculo?.nombre}{m.vehiculo?.patente && ` · ${m.vehiculo.patente}`} · carga {m.resumen.cargaTotal}/{m.vehiculo?.capacidad ?? "?"}</span>
          <span className="text-sm">· por cobrar {clp(m.resumen.porCobrar)}</span>
          <span className="ml-auto flex flex-wrap gap-2">
            <a className="boton boton-secundario" href={`${url}/pdf`} target="_blank" rel="noopener noreferrer">Ver PDF</a>
            <a className="boton boton-secundario" href={`${url}/pdf?descargar=1`}>Descargar PDF</a>
          </span>
        </div>
        <p className="mt-2 text-xs text-marino-suave">{ETIQUETA_ORDEN[m.ruta.ordenFuente]}{m.ruta.ordenDetalle && ` · ${m.ruta.ordenDetalle}`}{m.ruta.distanciaM !== null && ` · ${(m.ruta.distanciaM / 1000).toFixed(1)} km`}{m.ruta.duracionS !== null && ` · ${Math.round(m.ruta.duracionS / 60)} min estimados`}</p>
        {m.vehiculo && m.resumen.cargaTotal > m.vehiculo.capacidad && <p className="mt-2 rounded-lg bg-error-fondo px-3 py-2 text-sm text-error">La carga supera la capacidad configurada del vehículo. Mueve paradas a otra ruta.</p>}
        {m.resumen.sinUbicacion > 0 && <p className="mt-2 rounded-lg bg-aviso px-3 py-2 text-sm text-aviso-texto">{m.resumen.sinUbicacion} parada(s) sin ubicación validada: revisa la dirección en el pedido antes de salir.</p>}

        {abierta && (
          <div className="mt-4 flex flex-wrap items-end gap-3">
            <form className="flex flex-wrap items-end gap-2" onSubmit={async (e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              const v = String(f.get("rep") ?? "");
              if (await ejecutar(url, { accion: "asignar_repartidor", repartidorId: v || null })) setAviso("Repartidor asignado.");
            }}>
              <label className="text-sm font-semibold">Repartidor
                <select name="rep" defaultValue={m.repartidor?.id ?? ""} className="campo mt-1">
                  <option value="">Sin asignar</option>
                  {repartidores.map((r) => <option key={r.id} value={r.id}>{r.nombre}</option>)}
                </select>
              </label>
              <button className="boton boton-secundario" disabled={ocupado}>Asignar</button>
            </form>
            {m.ruta.estado === "planificada" && (
              <button type="button" className="boton boton-primario" disabled={ocupado || !m.repartidor} title={m.repartidor ? "" : "Asigna un repartidor primero"} onClick={async () => {
                if (!window.confirm("¿Iniciar el reparto? El repartidor podrá cerrar las paradas desde su celular.")) return;
                if (await ejecutar(url, { accion: "iniciar" })) setAviso("Reparto iniciado.");
              }}>Iniciar reparto</button>
            )}
            <button type="button" className="boton boton-secundario" disabled={ocupado} onClick={async () => {
              if (!window.confirm("¿Cerrar la ruta? Todas las paradas deben estar cerradas o retiradas.")) return;
              if (await ejecutar(url, { accion: "cerrar" })) setAviso("Ruta cerrada.");
            }}>Cerrar ruta</button>
          </div>
        )}
        <Mensajes error={error} aviso={aviso} />
      </section>

      {abierta && orden.length > 0 && (
        <section>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <h2 className="text-2xl font-bold">Paradas pendientes</h2>
            <span className="ml-auto flex flex-wrap gap-2">
              {mapasConfigurado && (
                <button type="button" className="boton boton-secundario" disabled={ocupado} onClick={async () => {
                  const r = await ejecutar<{ resultado: { avisos: string[] } }>(url, { accion: "optimizar" });
                  if (r) setAviso(`Orden calculado por el servicio de rutas.${r.resultado.avisos.length ? ` ${r.resultado.avisos.join(". ")}.` : ""}`);
                }}>Calcular orden por calles</button>
              )}
              {cambiado && (
                <>
                  <button type="button" className="boton boton-secundario" onClick={() => setOrden(pendientesIniciales)}>Deshacer</button>
                  <button type="button" className="boton boton-primario" disabled={ocupado} onClick={async () => {
                    if (await ejecutar(url, { accion: "reordenar", paradas: orden })) setAviso("Orden guardado.");
                  }}>Guardar orden</button>
                </>
              )}
            </span>
          </div>
          <ol className="space-y-3">
            {orden.map((id, i) => {
              const pa = porId.get(id);
              if (!pa) return null;
              return (
                <li key={id}>
                  <TarjetaParada pa={{ ...pa, posicion: cerradas.length + i + 1 }} enlacePedido={`/portal/pedidos/${pa.pedido.id}`} acciones={
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <button type="button" className="boton boton-secundario min-h-9 px-3 py-1" aria-label="Subir" disabled={i === 0} onClick={() => mover(i, -1)}>↑</button>
                        <button type="button" className="boton boton-secundario min-h-9 px-3 py-1" aria-label="Bajar" disabled={i === orden.length - 1} onClick={() => mover(i, 1)}>↓</button>
                        {otrasRutas.length > 0 && (
                          <form className="flex items-center gap-2" onSubmit={async (e) => {
                            e.preventDefault();
                            const f = new FormData(e.currentTarget);
                            if (await ejecutar(`/api/portal/reparto/paradas/${id}`, { accion: "mover", rutaId: f.get("ruta") })) setAviso("Parada movida.");
                          }}>
                            <select name="ruta" className="campo h-9 min-h-0 w-auto py-1 text-sm" aria-label="Mover a la ruta">
                              {otrasRutas.map((r) => <option key={r.id} value={r.id}>{r.numero} · {r.vehiculo}</option>)}
                            </select>
                            <button className="boton boton-secundario min-h-9 py-1 text-sm" disabled={ocupado}>Mover</button>
                          </form>
                        )}
                        <button type="button" className="text-sm text-error underline" disabled={ocupado} onClick={async () => {
                          const motivo = window.prompt("¿Por qué se retira de la ruta? (el pedido queda pendiente de asignación)");
                          if (motivo === null) return;
                          if (await ejecutar(`/api/portal/reparto/paradas/${id}`, { accion: "retirar", motivo })) setAviso("Parada retirada.");
                        }}>Retirar de la ruta</button>
                      </div>
                      {m.ruta.estado === "en_reparto" && !cambiado && (
                        <details className="rounded-lg border border-celeste-borde p-3">
                          <summary className="cursor-pointer text-sm font-semibold">Registrar cierre en nombre del repartidor</summary>
                          <div className="mt-3"><CierreParada paradaId={id} endpoint={`/api/portal/reparto/paradas/${id}/cerrar`} montoPendiente={pa.pedido.montoPendiente} medioPago={pa.pedido.medioPago} /></div>
                        </details>
                      )}
                    </div>
                  } />
                </li>
              );
            })}
          </ol>
        </section>
      )}

      {cerradas.length > 0 && (
        <section>
          <h2 className="mb-3 text-2xl font-bold">Paradas cerradas</h2>
          <p className="mb-3 text-sm text-marino-suave">Los cierres se conservan aunque cambie la ruta. Para corregir uno, entra al pedido.</p>
          <ol className="space-y-3">
            {cerradas.map((pa) => <li key={pa.id}><TarjetaParada pa={pa} enlacePedido={`/portal/pedidos/${pa.pedido.id}`} /></li>)}
          </ol>
        </section>
      )}
      {m.paradas.length === 0 && <p className="rounded-xl bg-white p-5 text-marino-suave">Esta ruta aún no tiene paradas.</p>}
    </div>
  );
}
