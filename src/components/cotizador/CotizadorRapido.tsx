"use client";

import Link from "next/link";
import { useEffect, useId, useState } from "react";
import { clp, fechaLarga } from "@/lib/formato";
import { useCotizacion } from "./useCotizacion";
import type { ProductoPublico } from "./tipos";

/**
 * Cotizador del inicio: bidones y comuna. Recalcula en el servidor
 * medio segundo después de cada cambio. El navegador no calcula montos.
 */
export function CotizadorRapido({ bidones, comunas }: { bidones: ProductoPublico[]; comunas: string[] }) {
  const uid = useId();
  const [productoId, setProductoId] = useState(bidones[0]?.id ?? "");
  const [cantidad, setCantidad] = useState(10);
  const [comuna, setComuna] = useState("Santiago");
  const { estado, solicitar } = useCotizacion();

  useEffect(() => {
    if (!productoId || cantidad < 1 || !comuna) return;
    const t = setTimeout(() => {
      void solicitar({ comuna, lineas: [{ productoId, cantidad }], frecuencia: "puntual", fechaEntrega: null });
    }, 400);
    return () => clearTimeout(t);
  }, [productoId, cantidad, comuna, solicitar]);

  const r = estado.fase === "listo" ? estado.respuesta : estado.fase === "cargando" ? estado.anterior : undefined;
  const c = r?.ok ? r.cotizacion : null;
  const esDemo = bidones.find((b) => b.id === productoId)?.esPrecioDemo ?? false;
  const enlaceCompleto = `/cotizar?${new URLSearchParams({ [productoId]: String(cantidad), comuna }).toString()}`;

  return (
    <div className="ticket overflow-hidden shadow-[0_18px_40px_-24px_#0e2a5c66]">
      <div className="px-5 pt-5 pb-5 sm:px-6">
        <p className="font-display text-xl font-bold">Calcula tu pedido</p>

        <div className="mt-4 grid grid-cols-[1fr_auto] gap-3">
          <div>
            <label htmlFor={`${uid}-p`} className="mb-1 block text-sm font-semibold">Formato</label>
            <select id={`${uid}-p`} className="campo" value={productoId} onChange={(e) => setProductoId(e.target.value)}>
              {bidones.map((b) => <option key={b.id} value={b.id}>{b.nombre}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor={`${uid}-n`} className="mb-1 block text-sm font-semibold">Cantidad</label>
            <input
              id={`${uid}-n`}
              type="number"
              inputMode="numeric"
              min={1}
              max={500}
              className="campo w-24 text-center tabular-nums"
              value={cantidad}
              onChange={(e) => setCantidad(Math.max(1, Math.min(500, Math.floor(Number(e.target.value) || 1))))}
            />
          </div>
        </div>

        <div className="mt-3">
          <label htmlFor={`${uid}-c`} className="mb-1 block text-sm font-semibold">Comuna de despacho</label>
          <select id={`${uid}-c`} className="campo" value={comuna} onChange={(e) => setComuna(e.target.value)}>
            {comunas.map((x) => <option key={x} value={x}>{x}</option>)}
          </select>
        </div>
      </div>

      <div className="ticket-corte" aria-hidden="true" />

      <div className="bg-celeste/40 px-5 py-5 sm:px-6" aria-live="polite" aria-busy={estado.fase === "cargando"}>
        {c ? (
          <>
            <dl className="space-y-1 text-sm">
              <div className="flex justify-between"><dt>Neto</dt><dd className="tabular-nums">{clp(c.netoAfecto)}</dd></div>
              <div className="flex justify-between"><dt>IVA 19 %</dt><dd className="tabular-nums">{clp(c.iva)}</dd></div>
              <div className="flex justify-between"><dt>Despacho</dt><dd>Sin costo</dd></div>
            </dl>
            <p className="mt-3 flex items-baseline justify-between">
              <span className="font-semibold">Total</span>
              <span className={`font-display text-4xl font-bold tabular-nums transition-opacity ${estado.fase === "cargando" ? "opacity-50" : ""}`}>{clp(c.total)}</span>
            </p>
            <p className="mt-2 text-sm text-marino-suave">Entrega desde el {fechaLarga(c.fechaEntrega)}, entre {c.ventanaEntrega.replace(" a ", " y ")}.</p>
          </>
        ) : r && !r.ok ? (
          <p role="alert" className="text-sm text-error">{r.errores[0]?.mensaje}</p>
        ) : estado.fase === "error" ? (
          <p role="alert" className="text-sm text-error">{estado.mensaje}</p>
        ) : (
          <p className="text-sm text-marino-suave">Calculando…</p>
        )}
        <Link href={enlaceCompleto} className="boton boton-primario mt-4 w-full">Agregar dispensadores y cotizar</Link>
        {esDemo && <p className="mt-2 text-center text-xs text-marino-suave">Precio de demostración</p>}
      </div>
    </div>
  );
}
