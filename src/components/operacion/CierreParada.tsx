"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { enviarJson } from "@/lib/http-cliente";
import { clp, fechaLarga } from "@/lib/formato";

type Resultado = "ENTREGADO" | "NO_ENTREGADO" | "CAMBIO_DE_FECHA";

interface CierrePendiente {
  url: string;
  cuerpo: {
    resultado: Resultado;
    receptor?: string;
    motivo?: string;
    nuevaFecha?: string;
    observaciones?: string;
    pagoDeclarado?: number;
    idempotencyKey: string;
  };
  intentos: number;
}

const CLAVE = (parada: string) => `rdm-cierre-${parada}`;

/** Cierres sin confirmar se recuerdan en este dispositivo para reintentarlos con la MISMA clave. */
function leerPendiente(parada: string): CierrePendiente | null {
  try {
    const t = localStorage.getItem(CLAVE(parada));
    return t ? (JSON.parse(t) as CierrePendiente) : null;
  } catch {
    return null;
  }
}
function guardarPendiente(parada: string, p: CierrePendiente | null) {
  try {
    if (p) localStorage.setItem(CLAVE(parada), JSON.stringify(p));
    else localStorage.removeItem(CLAVE(parada));
  } catch {
    // Sin almacenamiento: el estado pendiente se mantiene mientras la página esté abierta.
  }
}

/**
 * Cierre de una parada. Solo muestra éxito cuando el servidor confirmó que lo guardó.
 * Si la conexión falla, el cierre queda "pendiente de envío" y se reintenta con la misma
 * clave (la base lo reconoce y no lo duplica).
 */
export function CierreParada({ paradaId, endpoint, montoPendiente, medioPago }: { paradaId: string; endpoint: string; montoPendiente: number; medioPago: string }) {
  const router = useRouter();
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const [pendiente, setPendiente] = useState<CierrePendiente | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [exito, setExito] = useState<string | null>(null);

  useEffect(() => {
    setPendiente(leerPendiente(paradaId));
  }, [paradaId]);

  const enviar = useCallback(async (p: CierrePendiente) => {
    setEnviando(true);
    setError(null);
    const r = await enviarJson<{ cierre: { resultado: Resultado; nuevaFecha?: string; repetido: boolean } }>(p.url, "POST", p.cuerpo);
    setEnviando(false);
    if (r.estado === 0 || r.estado >= 500) {
      // No sabemos si llegó: queda pendiente y se reintenta con la misma clave.
      const sig = { ...p, intentos: p.intentos + 1 };
      guardarPendiente(paradaId, sig);
      setPendiente(sig);
      setError("Sin conexión con el servidor. El cierre NO está guardado todavía: quedó pendiente de envío.");
      return;
    }
    guardarPendiente(paradaId, null);
    setPendiente(null);
    if (!r.datos.ok) {
      setError(r.datos.error ?? "No se pudo guardar el cierre.");
      return;
    }
    const c = r.datos.cierre;
    setExito(c.resultado === "ENTREGADO" ? "Entrega guardada." : `Guardado. El pedido quedó reprogramado para el ${c.nuevaFecha ? fechaLarga(c.nuevaFecha) : "día hábil siguiente"}.`);
    setResultado(null);
    router.refresh();
  }, [paradaId, router]);

  // Reintento automático al recuperar la conexión.
  useEffect(() => {
    if (!pendiente) return;
    const alVolver = () => void enviar(pendiente);
    window.addEventListener("online", alVolver);
    return () => window.removeEventListener("online", alVolver);
  }, [pendiente, enviar]);

  if (exito) return <p role="status" className="rounded-lg bg-green-50 px-3 py-2 text-sm font-semibold text-green-800">{exito}</p>;

  if (pendiente) {
    return (
      <div role="alert" className="rounded-lg bg-aviso p-3 text-sm text-aviso-texto">
        <p><strong>Cierre pendiente de envío</strong> ({pendiente.cuerpo.resultado.replaceAll("_", " ").toLowerCase()}). Aún no está guardado en el sistema.</p>
        {error && <p className="mt-1">{error}</p>}
        <button type="button" className="boton boton-primario mt-2" disabled={enviando} onClick={() => void enviar(pendiente)}>{enviando ? "Enviando…" : "Reintentar envío"}</button>
      </div>
    );
  }

  const opcion = (r: Resultado, texto: string, clase: string) => (
    <button type="button" aria-pressed={resultado === r} onClick={() => { setResultado(resultado === r ? null : r); setError(null); }}
      className={`boton min-h-12 flex-1 ${resultado === r ? clase : "boton-secundario"}`}>{texto}</button>
  );

  return (
    <div>
      <div className="flex flex-wrap gap-2">
        {opcion("ENTREGADO", "Entregado", "bg-hoja text-white")}
        {opcion("NO_ENTREGADO", "No entregado", "bg-error text-white")}
        {opcion("CAMBIO_DE_FECHA", "Cambio de fecha", "bg-amber-600 text-white")}
      </div>
      {resultado && (
        <form className="mt-3 space-y-3 rounded-lg bg-celeste p-3" onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          const pago = String(f.get("pago") ?? "").replace(/\D/g, "");
          const p: CierrePendiente = {
            url: endpoint,
            cuerpo: {
              resultado,
              receptor: resultado === "ENTREGADO" ? String(f.get("receptor") ?? "").trim() : undefined,
              motivo: resultado !== "ENTREGADO" ? String(f.get("motivo") ?? "").trim() : undefined,
              nuevaFecha: resultado === "CAMBIO_DE_FECHA" ? String(f.get("nuevaFecha") ?? "") : undefined,
              observaciones: String(f.get("observaciones") ?? "").trim() || undefined,
              pagoDeclarado: resultado === "ENTREGADO" && pago ? Number(pago) : undefined,
              idempotencyKey: crypto.randomUUID(),
            },
            intentos: 0,
          };
          guardarPendiente(paradaId, p);
          void enviar(p);
        }}>
          {resultado === "ENTREGADO" && (
            <>
              <label className="block text-sm font-semibold">Quién recibió<input name="receptor" required minLength={2} maxLength={120} className="campo mt-1" autoComplete="off" /></label>
              {montoPendiente > 0 && (
                <label className="block text-sm font-semibold">Monto cobrado al entregar (si corresponde)
                  <input name="pago" inputMode="numeric" className="campo mt-1" placeholder={`Pendiente ${clp(montoPendiente)} · ${medioPago}`} />
                  <span className="mt-1 block text-xs font-normal text-marino-suave">Se registra como declarado por el repartidor; Mauricio lo concilia.</span>
                </label>
              )}
            </>
          )}
          {resultado !== "ENTREGADO" && (
            <label className="block text-sm font-semibold">Motivo<input name="motivo" required minLength={3} maxLength={500} className="campo mt-1" placeholder={resultado === "NO_ENTREGADO" ? "Ej.: nadie en el domicilio" : "Ej.: cliente pidió el viernes"} /></label>
          )}
          {resultado === "CAMBIO_DE_FECHA" && (
            <label className="block text-sm font-semibold">Nueva fecha<input name="nuevaFecha" type="date" required className="campo mt-1" /></label>
          )}
          {resultado === "NO_ENTREGADO" && <p className="text-xs">Se reprogramará automáticamente para el siguiente día de reparto.</p>}
          <label className="block text-sm font-semibold">Observaciones (opcional)<input name="observaciones" maxLength={500} className="campo mt-1" /></label>
          <button className="boton boton-primario w-full" disabled={enviando}>{enviando ? "Guardando…" : "Guardar cierre"}</button>
        </form>
      )}
      {error && <p role="alert" className="mt-2 rounded-lg bg-error-fondo px-3 py-2 text-sm text-error">{error}</p>}
    </div>
  );
}
