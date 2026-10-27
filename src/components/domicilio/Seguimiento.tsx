"use client";

import { useCallback, useEffect, useState } from "react";
import type { SeguimientoPedido } from "@/lib/domicilio/servicio";
import { ETIQUETA_ESTADO, ETIQUETA_MEDIO, ETIQUETA_PAGO, type EstadoPedido, type MedioPago, type PagoEstado } from "@/lib/domicilio/tipos";
import { clp, fechaLarga } from "@/lib/formato";
import { enviarJson } from "@/lib/http-cliente";
import { prepararComprobante } from "./comprimir";

function leerFragmento(): { numero: string; token: string } | null {
  const p = new URLSearchParams(window.location.hash.slice(1));
  const numero = p.get("n");
  const token = p.get("t");
  return numero && token ? { numero, token } : null;
}

function situacion(p: SeguimientoPedido): string {
  if (p.estado === "ENTREGADO") return "Entregado.";
  if (p.estado === "ANULADO") return "Este pedido fue anulado.";
  if (p.confirmacion === "pendiente") return "Pendiente de confirmación: te contactaremos para confirmarlo.";
  return `Confirmado para el ${fechaLarga(p.fechaProgramada)}.`;
}

export function Seguimiento() {
  const [clave, setClave] = useState<{ numero: string; token: string } | null | undefined>(undefined);
  const [pedido, setPedido] = useState<SeguimientoPedido | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [subiendo, setSubiendo] = useState(false);
  const [msgSubida, setMsgSubida] = useState<{ ok: boolean; texto: string } | null>(null);

  const cargar = useCallback(async (c: { numero: string; token: string }) => {
    const r = await enviarJson<{ pedido: SeguimientoPedido }>("/api/domicilio/seguimiento", "POST", c);
    if (r.datos.ok) {
      setPedido(r.datos.pedido);
      setError(null);
    } else setError(r.datos.error ?? "No pudimos cargar el pedido.");
  }, []);

  useEffect(() => {
    const c = leerFragmento();
    setClave(c);
    if (c) void cargar(c);
  }, [cargar]);

  async function subir(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!clave || subiendo) return;
    const f = new FormData(e.currentTarget);
    const original = f.get("archivo");
    if (!(original instanceof File) || original.size === 0) {
      setMsgSubida({ ok: false, texto: "Elige la foto o el PDF del comprobante." });
      return;
    }
    setSubiendo(true);
    setMsgSubida(null);
    const archivo = await prepararComprobante(original);
    if (archivo.size > 4 * 1024 * 1024) {
      setSubiendo(false);
      setMsgSubida({ ok: false, texto: "El archivo pesa más de 4 MB. Prueba con una captura de pantalla." });
      return;
    }
    const cuerpo = new FormData();
    cuerpo.set("numero", clave.numero);
    cuerpo.set("token", clave.token);
    cuerpo.set("archivo", archivo, archivo.name);
    const monto = String(f.get("monto") ?? "");
    if (monto) cuerpo.set("monto", monto);
    try {
      const res = await fetch("/api/domicilio/comprobante", { method: "POST", body: cuerpo });
      const j = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; mensaje?: string };
      // Solo se informa éxito cuando el servidor confirmó que lo guardó.
      setMsgSubida(j.ok ? { ok: true, texto: j.mensaje ?? "Comprobante recibido." } : { ok: false, texto: j.error ?? "No pudimos subir el comprobante." });
      if (j.ok) {
        (e.target as HTMLFormElement).reset();
        await cargar(clave);
      }
    } catch {
      setMsgSubida({ ok: false, texto: "No pudimos confirmar la subida. Revisa tu conexión e inténtalo de nuevo (no se duplicará)." });
    } finally {
      setSubiendo(false);
    }
  }

  if (clave === undefined) return <p className="text-marino-suave">Cargando…</p>;
  if (clave === null) return <p className="rounded-lg bg-aviso p-4 text-aviso-texto">Abre el enlace de seguimiento que recibiste al hacer tu pedido.</p>;
  if (error) return <p role="alert" className="rounded-lg bg-error-fondo p-4 text-error">{error}</p>;
  if (!pedido) return <p className="text-marino-suave">Cargando…</p>;

  const p = pedido;
  const admiteComprobante = p.medioPago === "transferencia" && !["ANULADO", "ENTREGADO"].includes(p.estado) && p.pagoEstado !== "pagado";
  return (
    <div className="space-y-6">
      <div className="ticket">
        <div className="p-6">
          <p className="font-display text-3xl font-bold">{p.numero}</p>
          <p className="mt-1 text-lg">{situacion(p)}</p>
          <dl className="mt-4 grid gap-2 text-sm sm:grid-cols-2">
            <div><dt className="font-semibold">Estado</dt><dd>{ETIQUETA_ESTADO[p.estado as EstadoPedido] ?? p.estado}</dd></div>
            <div><dt className="font-semibold">Pago</dt><dd>{ETIQUETA_PAGO[p.pagoEstado as PagoEstado]} · {ETIQUETA_MEDIO[p.medioPago as MedioPago]}</dd></div>
            <div><dt className="font-semibold">Entrega</dt><dd>{fechaLarga(p.fechaProgramada)} · {p.comuna}</dd></div>
            <div><dt className="font-semibold">Total</dt><dd className="tabular-nums">{clp(p.total)}{p.montoPagado > 0 && p.pagoEstado !== "pagado" ? ` (pagado ${clp(p.montoPagado)})` : ""}</dd></div>
          </dl>
        </div>
        <div className="ticket-corte" aria-hidden="true" />
        <ul className="p-6 text-sm">{p.lineas.map((l) => <li key={l.nombre}>{l.cantidad} × {l.nombre}</li>)}</ul>
      </div>

      {p.medioPago === "transferencia" && p.transferencia && admiteComprobante && (
        <div className="rounded-xl border border-celeste-borde bg-white p-6">
          <h2 className="font-display text-2xl font-bold">Datos para transferir</h2>
          <dl className="mt-3 grid gap-1 text-sm">
            <div><dt className="inline font-semibold">Banco: </dt><dd className="inline">{p.transferencia.banco}</dd></div>
            {p.transferencia.tipoCuenta && <div><dt className="inline font-semibold">Tipo de cuenta: </dt><dd className="inline">{p.transferencia.tipoCuenta}</dd></div>}
            <div><dt className="inline font-semibold">Número: </dt><dd className="inline">{p.transferencia.numeroCuenta}</dd></div>
            {p.transferencia.titular && <div><dt className="inline font-semibold">Titular: </dt><dd className="inline">{p.transferencia.titular}</dd></div>}
            {p.transferencia.rut && <div><dt className="inline font-semibold">RUT: </dt><dd className="inline">{p.transferencia.rut}</dd></div>}
            {p.transferencia.correo && <div><dt className="inline font-semibold">Correo: </dt><dd className="inline">{p.transferencia.correo}</dd></div>}
            <div><dt className="inline font-semibold">Monto: </dt><dd className="inline tabular-nums">{clp(Math.max(p.total - p.montoPagado, 0))}</dd></div>
          </dl>
        </div>
      )}

      {admiteComprobante && (
        <form onSubmit={subir} className="rounded-xl border border-celeste-borde bg-white p-6">
          <h2 className="font-display text-2xl font-bold">Adjuntar comprobante</h2>
          <p className="mt-1 text-sm text-marino-suave">Foto, captura o PDF (máx. 4 MB). Lo revisaremos antes de confirmar: subirlo no confirma el pedido automáticamente.</p>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <label className="block text-sm font-semibold">Archivo
              <input name="archivo" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" className="campo mt-1 py-2" required />
            </label>
            <label className="block text-sm font-semibold">Monto transferido (opcional)
              <input name="monto" inputMode="numeric" className="campo mt-1" placeholder="Ej.: 10000" />
            </label>
          </div>
          {msgSubida && <p role={msgSubida.ok ? "status" : "alert"} className={`mt-3 rounded-lg p-3 text-sm ${msgSubida.ok ? "bg-celeste" : "bg-error-fondo text-error"}`}>{msgSubida.texto}</p>}
          <button className="boton boton-primario mt-4" disabled={subiendo}>{subiendo ? "Subiendo…" : "Subir comprobante"}</button>
        </form>
      )}

      {p.comprobantes.length > 0 && (
        <div className="rounded-xl border border-celeste-borde bg-white p-6 text-sm">
          <h2 className="font-display text-xl font-bold">Comprobantes enviados</h2>
          <ul className="mt-2 space-y-1">
            {p.comprobantes.map((c) => (
              <li key={c.subidoEn}>{c.nombre} · {c.estado === "pendiente" ? "en revisión" : c.estado}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
