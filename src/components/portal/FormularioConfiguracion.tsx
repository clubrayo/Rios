"use client";

import { useState } from "react";
import { enviarJson } from "@/lib/http-cliente";
import type { ConfigCotizacion } from "@/lib/portal/repo";

const CAMPOS: [keyof ConfigCotizacion, string, string?][] = [
  ["banco", "Banco"],
  ["tipo_cuenta", "Tipo de cuenta", "Corriente, vista, ahorro…"],
  ["numero_cuenta", "Número de cuenta"],
  ["titular_cuenta", "Titular"],
  ["rut_titular", "RUT del titular"],
  ["correo_pagos", "Correo para avisos de pago"],
];

export function FormularioConfiguracion({ inicial }: { inicial: ConfigCotizacion }) {
  const [v, setV] = useState(inicial);
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);
  const set = (k: keyof ConfigCotizacion) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setV({ ...v, [k]: e.target.value });
  return (
    <form className="space-y-6" onSubmit={async (e) => {
      e.preventDefault();
      const r = await enviarJson("/api/portal/configuracion", "PUT", v);
      setMsg(r.datos.ok ? { ok: true, texto: "Configuración guardada. Se aplicará a las próximas cotizaciones que emitas." } : { ok: false, texto: r.datos.error ?? "No se pudo guardar." });
    }}>
      <fieldset className="rounded-xl border border-celeste-borde bg-white p-5">
        <legend className="px-1 text-xl font-bold">Datos para transferencia</legend>
        <p className="mb-4 text-sm text-marino-suave">Aparecen en el PDF solo si completas al menos banco y número de cuenta. No los inventamos.</p>
        <div className="grid gap-4 sm:grid-cols-2">
          {CAMPOS.map(([k, t, ph]) => (
            <label key={k} className="text-sm font-semibold">{t}
              <input className="campo mt-1 font-normal" value={v[k] ?? ""} placeholder={ph} onChange={set(k)} />
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="rounded-xl border border-celeste-borde bg-white p-5">
        <legend className="px-1 text-xl font-bold">Textos de la cotización</legend>
        <label className="block text-sm font-semibold">Condiciones generales <span className="font-normal text-marino-suave">(se imprimen en todas las cotizaciones)</span>
          <textarea className="campo mt-1 min-h-28 font-normal" maxLength={2000} value={v.condiciones_generales ?? ""} onChange={set("condiciones_generales")} />
        </label>
        <label className="mt-4 block text-sm font-semibold">Observaciones por defecto <span className="font-normal text-marino-suave">(se copian al crear un borrador)</span>
          <textarea className="campo mt-1 min-h-20 font-normal" maxLength={1000} value={v.observaciones_defecto ?? ""} onChange={set("observaciones_defecto")} />
        </label>
      </fieldset>
      {msg && <p role={msg.ok ? "status" : "alert"} className={`text-sm ${msg.ok ? "text-hoja" : "text-error"}`}>{msg.texto}</p>}
      <button className="boton boton-primario">Guardar configuración</button>
    </form>
  );
}
