"use client";

import Link from "next/link";
import { useState } from "react";
import { enviarJson } from "@/lib/http-cliente";

export function FormularioRegistro() {
  const [error, setError] = useState<string | null>(null);
  const [revisarCorreo, setRevisarCorreo] = useState(false);
  const [enviando, setEnviando] = useState(false);

  async function enviar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    if (f.get("clave") !== f.get("clave2")) return setError("Las contraseñas no coinciden.");
    setEnviando(true);
    setError(null);
    const r = await enviarJson<{ confirmarCorreo?: boolean; destino?: string }>("/api/auth/registro", "POST", {
      nombre: f.get("nombre"),
      correo: f.get("correo"),
      clave: f.get("clave"),
    });
    setEnviando(false);
    if (!r.datos.ok) return setError(r.datos.error ?? "No pudimos crear la cuenta.");
    if (r.datos.confirmarCorreo) return setRevisarCorreo(true);
    window.location.assign(r.datos.destino ?? "/cuenta");
  }

  if (revisarCorreo) {
    return (
      <div role="status" className="rounded-xl bg-celeste p-5">
        <p className="font-display text-xl font-bold">Revisa tu correo</p>
        <p className="mt-2">Te enviamos un enlace para confirmar tu cuenta. Después podrás ingresar y completar los datos de tu empresa.</p>
      </div>
    );
  }

  return (
    <form onSubmit={enviar} className="space-y-4" noValidate>
      <div>
        <label htmlFor="nombre" className="mb-1 block font-semibold">Tu nombre</label>
        <input id="nombre" name="nombre" autoComplete="name" required className="campo" />
      </div>
      <div>
        <label htmlFor="correo" className="mb-1 block font-semibold">Correo</label>
        <input id="correo" name="correo" type="email" autoComplete="email" required className="campo" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="clave" className="mb-1 block font-semibold">Contraseña</label>
          <input id="clave" name="clave" type="password" autoComplete="new-password" minLength={8} required className="campo" aria-describedby="clave-ayuda" />
          <p id="clave-ayuda" className="mt-1 text-xs text-marino-suave">Al menos 8 caracteres.</p>
        </div>
        <div>
          <label htmlFor="clave2" className="mb-1 block font-semibold">Repite la contraseña</label>
          <input id="clave2" name="clave2" type="password" autoComplete="new-password" required className="campo" />
        </div>
      </div>
      {error && <p role="alert" className="rounded-lg bg-error-fondo px-3 py-2 text-sm text-error">{error}</p>}
      <button className="boton boton-primario w-full" disabled={enviando}>{enviando ? "Creando cuenta…" : "Crear cuenta"}</button>
      <p className="text-sm text-marino-suave">
        ¿Ya tienes cuenta? <Link href="/ingresar" className="font-semibold text-agua underline underline-offset-4">Ingresa</Link>
      </p>
    </form>
  );
}
