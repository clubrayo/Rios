"use client";

import { useState } from "react";
import { enviarJson } from "@/lib/http-cliente";
import { validarRut, formatearRut } from "@/lib/chile/rut";

export function FormularioEmpresa({ comunas }: { comunas: string[] }) {
  const [tipo, setTipo] = useState<"empresa" | "persona">("empresa");
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [rut, setRut] = useState("");
  const rutMal = rut.trim() !== "" && !validarRut(rut);

  async function enviar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    if (!validarRut(f.rut ?? "")) return setError("Revisa el RUT: el dígito verificador no coincide.");
    setEnviando(true);
    setError(null);
    const r = await enviarJson("/api/cuenta/empresa", "POST", {
      tipo,
      rut: f.rut,
      razon_social: f.razon_social || null,
      nombre_contacto: f.nombre_contacto || null,
      giro: f.giro || null,
      correo: f.correo || null,
      telefono: f.telefono || null,
      direccion: f.direccion || null,
      comuna: f.comuna || null,
    });
    setEnviando(false);
    if (!r.datos.ok) return setError(r.datos.error ?? "No pudimos guardar los datos.");
    window.location.reload();
  }

  return (
    <form onSubmit={enviar} className="space-y-5" noValidate>
      <fieldset>
        <legend className="mb-2 font-semibold">¿Compras como empresa o como persona?</legend>
        <div className="grid grid-cols-2 gap-2">
          {(["empresa", "persona"] as const).map((t) => (
            <label key={t} className={`flex min-h-11 cursor-pointer items-center justify-center rounded-lg border px-3 font-medium ${tipo === t ? "border-agua bg-celeste" : "border-celeste-borde"}`}>
              <input type="radio" name="tipo_sel" className="sr-only" checked={tipo === t} onChange={() => setTipo(t)} />
              {t === "empresa" ? "Empresa" : "Persona"}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="rut" className="mb-1 block font-semibold">RUT</label>
          <input id="rut" name="rut" required className="campo" placeholder="77.169.576-0" value={rut} onChange={(e) => setRut(e.target.value)}
            onBlur={() => validarRut(rut) && setRut(formatearRut(rut) ?? rut)} aria-invalid={rutMal} aria-describedby="rut-ayuda" />
          <p id="rut-ayuda" className={`mt-1 text-xs ${rutMal ? "text-error" : "text-marino-suave"}`}>{rutMal ? "El dígito verificador no coincide." : "Con o sin puntos y guion."}</p>
        </div>
        {tipo === "empresa" ? (
          <div>
            <label htmlFor="razon_social" className="mb-1 block font-semibold">Razón social</label>
            <input id="razon_social" name="razon_social" required className="campo" />
          </div>
        ) : <div />}
        <div>
          <label htmlFor="nombre_contacto" className="mb-1 block font-semibold">{tipo === "empresa" ? "Persona de contacto" : "Nombre completo"}</label>
          <input id="nombre_contacto" name="nombre_contacto" className="campo" autoComplete="name" />
        </div>
        {tipo === "empresa" && (
          <div>
            <label htmlFor="giro" className="mb-1 block font-semibold">Giro</label>
            <input id="giro" name="giro" className="campo" />
          </div>
        )}
        <div>
          <label htmlFor="correo" className="mb-1 block font-semibold">Correo para cotizaciones</label>
          <input id="correo" name="correo" type="email" className="campo" autoComplete="email" />
        </div>
        <div>
          <label htmlFor="telefono" className="mb-1 block font-semibold">Teléfono</label>
          <input id="telefono" name="telefono" type="tel" className="campo" autoComplete="tel" placeholder="+56 9 1234 5678" />
        </div>
        <div>
          <label htmlFor="direccion" className="mb-1 block font-semibold">Dirección de despacho</label>
          <input id="direccion" name="direccion" className="campo" autoComplete="street-address" />
        </div>
        <div>
          <label htmlFor="comuna" className="mb-1 block font-semibold">Comuna</label>
          <select id="comuna" name="comuna" className="campo" defaultValue="">
            <option value="">Elige una comuna</option>
            {comunas.map((c) => <option key={c}>{c}</option>)}
          </select>
        </div>
      </div>
      {error && <p role="alert" className="rounded-lg bg-error-fondo px-3 py-2 text-sm text-error">{error}</p>}
      <button className="boton boton-primario" disabled={enviando}>{enviando ? "Guardando…" : "Guardar datos"}</button>
    </form>
  );
}
