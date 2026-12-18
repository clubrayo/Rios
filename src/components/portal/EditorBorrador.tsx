"use client";

import { useState } from "react";
import { enviarJson } from "@/lib/http-cliente";
import { clp, fechaLarga } from "@/lib/formato";
import type { Borrador } from "@/lib/cotizacion-formal/esquema";
import type { ResultadoCalculo } from "@/lib/cotizacion-formal/calculo";
import type { DatosFaltantes } from "@/lib/cotizacion-formal/faltantes";

export interface ProductoEditor {
  id: string;
  nombre: string;
  precioNeto: number | null;
  esPrecioDemo: boolean;
  activo: boolean;
  /** Publicado para empresas. Solo estos se pueden agregar a una cotización. */
  ventaEmpresas?: boolean;
}

interface Props {
  id: string;
  inicial: Borrador;
  productos: ProductoEditor[];
  comunas: string[];
  calculoInicial: ResultadoCalculo;
  faltantesIniciales: DatosFaltantes;
}

const FRECUENCIAS: [Borrador["frecuencia"], string][] = [
  ["puntual", "Compra puntual"],
  ["semanal", "Semanal"],
  ["quincenal", "Quincenal"],
  ["mensual", "Mensual"],
];

const numeroONull = (s: string) => (s.trim() === "" ? null : Math.round(Number(s)));

export function EditorBorrador({ id, inicial, productos, comunas, calculoInicial, faltantesIniciales }: Props) {
  const [b, setB] = useState<Borrador>(inicial);
  const [calculo, setCalculo] = useState<ResultadoCalculo>(calculoInicial);
  const [faltantes, setFaltantes] = useState<DatosFaltantes>(faltantesIniciales);
  const [sucio, setSucio] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmarEmision, setConfirmarEmision] = useState(false);
  const [emitiendo, setEmitiendo] = useState(false);
  const porId = new Map(productos.map((p) => [p.id, p]));

  const cambiar = (parcial: Partial<Borrador>) => {
    setB((x) => ({ ...x, ...parcial }));
    setSucio(true);
    setConfirmarEmision(false);
  };
  const cambiarLinea = (i: number, parcial: Partial<Borrador["lineas"][number]>) =>
    cambiar({ lineas: b.lineas.map((l, j) => (j === i ? { ...l, ...parcial } : l)) });

  async function guardar(): Promise<ResultadoCalculo | null> {
    setGuardando(true);
    setError(null);
    const r = await enviarJson<{ calculo: ResultadoCalculo; faltantes: DatosFaltantes }>(`/api/portal/cotizaciones/${id}`, "PUT", { borrador: b });
    setGuardando(false);
    if (!r.datos.ok) {
      setError(r.datos.error ?? "No se pudo guardar.");
      return null;
    }
    setCalculo(r.datos.calculo);
    setFaltantes(r.datos.faltantes);
    setSucio(false);
    return r.datos.calculo;
  }

  async function emitir() {
    const vigente = sucio ? await guardar() : calculo;
    if (!vigente) return;
    // Total que Mauricio está viendo: si al emitir el catálogo ya es otro, el servidor pide revisar.
    const totalVisto = vigente.ok && "cotizacion" in vigente ? vigente.cotizacion.total : undefined;
    setEmitiendo(true);
    const r = await enviarJson<{ folio: string }>(`/api/portal/cotizaciones/${id}/emitir`, "POST", { confirmar: true, ...(totalVisto !== undefined ? { totalVisto } : {}) });
    setEmitiendo(false);
    if (!r.datos.ok) {
      if (r.estado === 409) {
        await guardar(); // recalcula con el catálogo vigente para mostrar los nuevos valores
        setConfirmarEmision(false);
      }
      return setError(r.datos.error ?? "No se pudo emitir.");
    }
    window.location.reload();
  }

  const disponibles = productos.filter((p) => p.activo && p.ventaEmpresas !== false && !b.lineas.some((l) => l.productoId === p.id));
  const c = calculo.ok && "cotizacion" in calculo ? calculo.cotizacion : null;
  const usaDemo = b.lineas.some((l) => l.precioUnitarioNeto === null && porId.get(l.productoId)?.esPrecioDemo);
  const bloqueos = [...faltantes.paraEmitir, ...(usaDemo ? ["Reemplaza los precios de demostración por el precio acordado"] : [])];

  return (
    <div className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_24rem]">
      <div className="space-y-8">
        <section aria-labelledby="productos" className="rounded-xl border border-celeste-borde bg-white p-5">
          <h2 id="productos" className="text-xl font-bold">Productos</h2>
          <p className="mb-4 text-sm text-marino-suave">Deja el precio vacío para usar el de catálogo. Los montos se calculan en el servidor al guardar.</p>
          {b.lineas.length === 0 && <p className="mb-3 text-sm text-marino-suave">Aún no hay productos.</p>}
          <div className="space-y-3">
            {b.lineas.map((l, i) => {
              const p = porId.get(l.productoId);
              return (
                <fieldset key={l.productoId} className="grid grid-cols-2 gap-3 rounded-lg border border-celeste-borde p-3 sm:grid-cols-[minmax(0,1fr)_6rem_8rem_6rem_auto] sm:items-end">
                  <legend className="sr-only">Línea {i + 1}</legend>
                  <div className="col-span-2 sm:col-span-1">
                    <span className="block text-xs text-marino-suave">Producto</span>
                    <span className="font-semibold">{p?.nombre ?? l.productoId}</span>
                    {p && l.precioUnitarioNeto === null && (
                      <span className={`block text-xs ${p.esPrecioDemo ? "text-aviso-texto" : "text-marino-suave"}`}>
                        Catálogo: {p.precioNeto !== null ? clp(p.precioNeto) : "sin precio"}{p.esPrecioDemo && " (demostración)"}
                      </span>
                    )}
                  </div>
                  <label className="text-xs text-marino-suave">Cantidad
                    <input type="number" min={1} inputMode="numeric" className="campo mt-1 tabular-nums" value={l.cantidad} onChange={(e) => cambiarLinea(i, { cantidad: Math.max(1, Math.floor(Number(e.target.value) || 1)) })} />
                  </label>
                  <label className="text-xs text-marino-suave">Precio unit. neto
                    <input type="number" min={0} inputMode="numeric" className="campo mt-1 tabular-nums" placeholder={p?.precioNeto?.toString() ?? ""} value={l.precioUnitarioNeto ?? ""} onChange={(e) => cambiarLinea(i, { precioUnitarioNeto: numeroONull(e.target.value) })} />
                  </label>
                  <label className="text-xs text-marino-suave">Descuento %
                    <input type="number" min={0} max={50} step="0.5" className="campo mt-1 tabular-nums" value={l.descuentoPorcentaje || ""} placeholder="0" onChange={(e) => cambiarLinea(i, { descuentoPorcentaje: Math.min(50, Math.max(0, Number(e.target.value) || 0)) })} />
                  </label>
                  <button type="button" className="boton boton-secundario text-sm" onClick={() => cambiar({ lineas: b.lineas.filter((_, j) => j !== i) })} aria-label={`Quitar ${p?.nombre ?? "línea"}`}>Quitar</button>
                </fieldset>
              );
            })}
          </div>
          {disponibles.length > 0 && (
            <div className="mt-4 flex flex-wrap items-end gap-2">
              <label htmlFor="agregar" className="sr-only">Agregar producto</label>
              <select id="agregar" className="campo max-w-xs" value="" onChange={(e) => e.target.value && cambiar({ lineas: [...b.lineas, { productoId: e.target.value, cantidad: 1, precioUnitarioNeto: null, descuentoPorcentaje: 0 }] })}>
                <option value="">Agregar producto…</option>
                {disponibles.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
              </select>
            </div>
          )}
        </section>

        <section aria-labelledby="entrega" className="rounded-xl border border-celeste-borde bg-white p-5">
          <h2 id="entrega" className="mb-4 text-xl font-bold">Entrega y condiciones</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="text-sm font-semibold">Comuna de despacho
              <select className="campo mt-1 font-normal" value={b.comuna ?? ""} onChange={(e) => cambiar({ comuna: e.target.value || null })}>
                <option value="">Elige una comuna</option>
                {comunas.map((x) => <option key={x}>{x}</option>)}
              </select>
            </label>
            <label className="text-sm font-semibold">Dirección de despacho
              <input className="campo mt-1 font-normal" value={b.direccion ?? ""} onChange={(e) => cambiar({ direccion: e.target.value || null })} />
            </label>
            <label className="text-sm font-semibold">Fecha de entrega <span className="font-normal text-marino-suave">(opcional)</span>
              <input type="date" className="campo mt-1 font-normal" value={b.fechaEntrega ?? ""} onChange={(e) => cambiar({ fechaEntrega: e.target.value || null })} />
            </label>
            <label className="text-sm font-semibold">Modalidad
              <select className="campo mt-1 font-normal" value={b.frecuencia} onChange={(e) => cambiar({ frecuencia: e.target.value as Borrador["frecuencia"] })}>
                {FRECUENCIAS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
              </select>
            </label>
            <label className="text-sm font-semibold">Despacho neto <span className="font-normal text-marino-suave">(vacío = según comuna)</span>
              <input type="number" min={0} className="campo mt-1 font-normal tabular-nums" placeholder="Sin costo" value={b.despachoNeto ?? ""} onChange={(e) => cambiar({ despachoNeto: numeroONull(e.target.value) })} />
            </label>
            <label className="text-sm font-semibold">Vigencia (días)
              <input type="number" min={1} max={90} className="campo mt-1 font-normal tabular-nums" value={b.vigenciaDias} onChange={(e) => cambiar({ vigenciaDias: Math.min(90, Math.max(1, Math.floor(Number(e.target.value) || 15))) })} />
            </label>
            <label className="flex items-center gap-2 text-sm font-semibold sm:col-span-2">
              <input type="checkbox" className="h-5 w-5" checked={b.credito} onChange={(e) => cambiar({ credito: e.target.checked })} />
              Factura con pago a 30 días (crédito)
            </label>
            <label className="text-sm font-semibold sm:col-span-2">Condición de pago <span className="font-normal text-marino-suave">(vacío = automática)</span>
              <input className="campo mt-1 font-normal" maxLength={300} value={b.condicionPago ?? ""} placeholder={c?.condicionPago} onChange={(e) => cambiar({ condicionPago: e.target.value || null })} />
            </label>
            <label className="text-sm font-semibold sm:col-span-2">Observaciones
              <textarea className="campo mt-1 min-h-24 font-normal" maxLength={1500} value={b.observaciones ?? ""} onChange={(e) => cambiar({ observaciones: e.target.value || null })} />
            </label>
          </div>
        </section>
      </div>

      <aside className="space-y-4 xl:sticky xl:top-6 xl:self-start" aria-live="polite">
        <div className="rounded-xl border border-celeste-borde bg-white p-5">
          <h2 className="text-xl font-bold">Totales</h2>
          {sucio && <p className="mt-1 text-sm text-aviso-texto">Hay cambios sin guardar. Los totales se actualizan al guardar.</p>}
          {c ? (
            <dl className="mt-3 space-y-1 text-sm">
              {[
                ["Subtotal neto", clp(c.subtotalNeto)],
                ...(c.descuentoNeto ? [["Descuentos", `−${clp(c.descuentoNeto)}`]] : []),
                ["Despacho", c.despachoNeto ? clp(c.despachoNeto) : "Sin costo"],
                ["Neto", clp(c.netoAfecto)],
                [`IVA ${Math.round(c.tasaIva * 100)} %`, clp(c.iva)],
              ].map(([k, v]) => <div key={k} className="flex justify-between"><dt>{k}</dt><dd className="tabular-nums">{v}</dd></div>)}
              <div className="flex justify-between border-t border-celeste-borde pt-2 text-lg font-bold"><dt>Total</dt><dd className="tabular-nums">{clp(c.total)}</dd></div>
              <p className="pt-2 text-xs text-marino-suave">Entrega {b.fechaEntrega ? "el" : "desde el"} {fechaLarga(c.fechaEntrega)}. Válida hasta el {fechaLarga(c.validaHasta)} si se emite hoy.</p>
            </dl>
          ) : "faltantes" in calculo ? (
            <ul className="mt-3 list-disc pl-5 text-sm text-marino-suave">{calculo.faltantes.map((f) => <li key={f}>{f}</li>)}</ul>
          ) : "errores" in calculo ? (
            <ul className="mt-3 list-disc pl-5 text-sm text-error">{calculo.errores.map((e) => <li key={e.mensaje}>{e.mensaje}</li>)}</ul>
          ) : null}
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" className="boton boton-primario" onClick={guardar} disabled={guardando || !sucio}>{guardando ? "Guardando…" : sucio ? "Guardar borrador" : "Guardado"}</button>
            <a href={`/api/portal/cotizaciones/${id}/pdf`} target="_blank" rel="noopener" className={`boton boton-secundario ${sucio || !c ? "pointer-events-none opacity-50" : ""}`} aria-disabled={sucio || !c}>Vista previa PDF</a>
          </div>
          {error && <p role="alert" className="mt-3 rounded-lg bg-error-fondo px-3 py-2 text-sm text-error">{error}</p>}
        </div>

        <div className="rounded-xl border border-celeste-borde bg-white p-5">
          <h2 className="text-xl font-bold">Emitir</h2>
          {bloqueos.length > 0 ? (
            <>
              <p className="mt-1 text-sm">Para emitir falta:</p>
              <ul className="mt-1 list-disc pl-5 text-sm text-error">{bloqueos.map((f) => <li key={f}>{f}</li>)}</ul>
            </>
          ) : (
            <p className="mt-1 text-sm text-marino-suave">Al emitir se asigna el folio y el documento queda fijo. Para corregirlo después tendrás que crear una revisión.</p>
          )}
          {faltantes.recomendados.length > 0 && (
            <>
              <p className="mt-3 text-sm">Recomendado completar:</p>
              <ul className="mt-1 list-disc pl-5 text-sm text-marino-suave">{faltantes.recomendados.map((f) => <li key={f}>{f}</li>)}</ul>
            </>
          )}
          {!confirmarEmision ? (
            <button type="button" className="boton boton-primario mt-4 w-full" disabled={bloqueos.length > 0 || !c} onClick={() => setConfirmarEmision(true)}>Emitir cotización</button>
          ) : (
            <div className="mt-4 rounded-lg bg-celeste p-3">
              <p className="text-sm font-semibold">¿Emitir con un total de {c ? clp(c.total) : "—"}?</p>
              <div className="mt-2 flex gap-2">
                <button type="button" className="boton boton-primario" onClick={emitir} disabled={emitiendo}>{emitiendo ? "Emitiendo…" : "Sí, emitir"}</button>
                <button type="button" className="boton boton-secundario" onClick={() => setConfirmarEmision(false)}>Cancelar</button>
              </div>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
