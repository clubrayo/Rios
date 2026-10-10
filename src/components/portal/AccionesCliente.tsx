"use client";

import { useState } from "react";
import { enviarJson } from "@/lib/http-cliente";

export function BotonNuevaCotizacion({ empresaId, solicitudId, texto = "Nueva cotización", clase = "boton boton-primario" }: { empresaId: string; solicitudId?: string; texto?: string; clase?: string }) {
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  return (
    <span className="inline-flex flex-col gap-1">
      <button type="button" className={clase} disabled={enviando} onClick={async () => {
        setEnviando(true);
        const r = await enviarJson<{ id?: string }>("/api/portal/cotizaciones", "POST", { empresaId, solicitudId: solicitudId ?? null });
        setEnviando(false);
        if (!r.datos.ok) return setError(r.datos.error ?? "No se pudo crear el borrador.");
        window.location.assign(`/portal/cotizaciones/${r.datos.id}`);
      }}>{enviando ? "Creando…" : texto}</button>
      {error && <span role="alert" className="text-sm text-error">{error}</span>}
    </span>
  );
}

export function VincularCuenta({ empresaId }: { empresaId: string }) {
  const [correo, setCorreo] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);
  return (
    <form className="flex flex-col gap-2 sm:flex-row" onSubmit={async (e) => {
      e.preventDefault();
      const r = await enviarJson(`/api/portal/contactos/${empresaId}/vincular`, "POST", { correo });
      setMsg(r.datos.ok ? { ok: true, texto: "Cuenta vinculada. El historial se conserva." } : { ok: false, texto: r.datos.error ?? "No se pudo vincular." });
      if (r.datos.ok) setTimeout(() => window.location.reload(), 800);
    }}>
      <label htmlFor="vinc" className="sr-only">Correo de la cuenta web</label>
      <input id="vinc" type="email" className="campo" placeholder="Correo con que se registró en la web" value={correo} onChange={(e) => setCorreo(e.target.value)} required />
      <button className="boton boton-secundario whitespace-nowrap">Vincular cuenta</button>
      {msg && <p role={msg.ok ? "status" : "alert"} className={`text-sm ${msg.ok ? "text-hoja" : "text-error"}`}>{msg.texto}</p>}
    </form>
  );
}
