"use client";

import Link from "next/link";
import { useState } from "react";
import { enviarJson } from "@/lib/http-cliente";
import { formatearRut, validarRut } from "@/lib/chile/rut";

export interface ValoresContacto {
  tipo: "empresa" | "persona";
  canal_origen?: "whatsapp" | "correo" | "telefono" | "web";
  razon_social: string;
  nombre_fantasia: string;
  nombre_contacto: string;
  rut: string;
  giro: string;
  correo: string;
  telefono: string;
  direccion: string;
  comuna: string;
}

export function FormularioContacto({ inicial, comunas, id }: { inicial: ValoresContacto; comunas: string[]; id?: string }) {
  const [v, setV] = useState(inicial);
  const [error, setError] = useState<string | null>(null);
  const [existente, setExistente] = useState<string | null>(null);
  const [guardado, setGuardado] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const rutMal = v.rut.trim() !== "" && !validarRut(v.rut);
  const set = (k: keyof ValoresContacto) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    setGuardado(false);
    setV({ ...v, [k]: e.target.value });
  };

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    if (rutMal) return setError("El RUT no es válido. Revisa el dígito verificador.");
    setEnviando(true);
    setError(null);
    setExistente(null);
    const cuerpo: Record<string, string | null> = {};
    for (const [k, val] of Object.entries(v)) cuerpo[k] = typeof val === "string" && val.trim() === "" ? null : val;
    if (id) delete cuerpo.canal_origen;
    const r = await enviarJson<{ id?: string; existente?: { id: string } }>(id ? `/api/portal/contactos/${id}` : "/api/portal/contactos", id ? "PATCH" : "POST", cuerpo);
    setEnviando(false);
    if (!r.datos.ok) {
      setError(r.datos.error ?? "No se pudo guardar.");
      if (r.datos.existente) setExistente(r.datos.existente.id);
      return;
    }
    if (id) {
      setGuardado(true);
      window.location.reload();
    } else window.location.assign(`/portal/clientes/${r.datos.id}`);
  }

  const campo = (k: keyof ValoresContacto, etiqueta: string, extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div>
      <label htmlFor={`c-${k}`} className="mb-1 block text-sm font-semibold">{etiqueta}</label>
      <input id={`c-${k}`} className="campo" value={v[k] ?? ""} onChange={set(k)} {...extra} />
    </div>
  );

  return (
    <form onSubmit={enviar} className="space-y-5" noValidate>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="c-tipo" className="mb-1 block text-sm font-semibold">Tipo</label>
          <select id="c-tipo" className="campo" value={v.tipo} onChange={set("tipo")}>
            <option value="empresa">Empresa</option>
            <option value="persona">Persona</option>
          </select>
        </div>
        {!id && (
          <div>
            <label htmlFor="c-canal" className="mb-1 block text-sm font-semibold">¿Cómo llegó?</label>
            <select id="c-canal" className="campo" value={v.canal_origen} onChange={set("canal_origen")}>
              <option value="whatsapp">WhatsApp</option>
              <option value="telefono">Teléfono</option>
              <option value="correo">Correo</option>
              <option value="web">Web</option>
            </select>
          </div>
        )}
        {v.tipo === "empresa" && campo("razon_social", "Razón social")}
        {v.tipo === "empresa" && campo("nombre_fantasia", "Nombre de fantasía")}
        {campo("nombre_contacto", v.tipo === "empresa" ? "Persona de contacto" : "Nombre")}
        <div>
          <label htmlFor="c-rut" className="mb-1 block text-sm font-semibold">RUT <span className="font-normal text-marino-suave">(opcional)</span></label>
          <input id="c-rut" className="campo" value={v.rut} onChange={set("rut")} onBlur={() => validarRut(v.rut) && setV({ ...v, rut: formatearRut(v.rut) ?? v.rut })} aria-invalid={rutMal} aria-describedby="c-rut-ayuda" />
          <p id="c-rut-ayuda" className={`mt-1 text-xs ${rutMal ? "text-error" : "text-marino-suave"}`}>{rutMal ? "El dígito verificador no coincide." : "Con o sin puntos y guion."}</p>
        </div>
        {v.tipo === "empresa" && campo("giro", "Giro")}
        {campo("telefono", "Teléfono / WhatsApp", { type: "tel", placeholder: "+56 9 1234 5678" })}
        {campo("correo", "Correo", { type: "email" })}
        {campo("direccion", "Dirección de despacho")}
        <div>
          <label htmlFor="c-comuna" className="mb-1 block text-sm font-semibold">Comuna</label>
          <select id="c-comuna" className="campo" value={v.comuna} onChange={set("comuna")}>
            <option value="">Sin indicar</option>
            {comunas.map((c) => <option key={c}>{c}</option>)}
          </select>
        </div>
      </div>
      <p className="text-sm text-marino-suave">Puedes guardar un contacto preliminar solo con nombre o razón social y completarlo después.</p>
      {error && (
        <p role="alert" className="rounded-lg bg-error-fondo px-3 py-2 text-sm text-error">
          {error} {existente && <Link href={`/portal/clientes/${existente}`} className="font-semibold underline">Ver cliente existente</Link>}
        </p>
      )}
      {guardado && <p role="status" className="text-sm text-hoja">Cambios guardados.</p>}
      <button className="boton boton-primario" disabled={enviando}>{enviando ? "Guardando…" : id ? "Guardar cambios" : "Crear contacto"}</button>
    </form>
  );
}
