"use client";

import Link from "next/link";
import { useState } from "react";
import { enviarJson } from "@/lib/http-cliente";

export function FormularioIngreso({ siguiente }: { siguiente: string | null }) {
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function enviar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setEnviando(true);
    setError(null);
    const r = await enviarJson<{ destino?: string }>("/api/auth/ingresar", "POST", { correo: f.get("correo"), clave: f.get("clave"), siguiente });
    setEnviando(false);
    if (!r.datos.ok) return setError(r.datos.error ?? "No pudimos iniciar sesión.");
    window.location.assign(r.datos.destino ?? "/cuenta");
  }

  return (
    <form onSubmit={enviar} className="space-y-4" noValidate>
      <div>
        <label htmlFor="correo" className="mb-1 block font-semibold">Correo</label>
        <input id="correo" name="correo" type="email" autoComplete="email" required className="campo" />
      </div>
      <div>
        <label htmlFor="clave" className="mb-1 block font-semibold">Contraseña</label>
        <input id="clave" name="clave" type="password" autoComplete="current-password" required className="campo" />
      </div>
      {error && <p role="alert" className="rounded-lg bg-error-fondo px-3 py-2 text-sm text-error">{error}</p>}
      <button className="boton boton-primario w-full" disabled={enviando}>{enviando ? "Ingresando…" : "Ingresar"}</button>
      <p className="text-sm text-marino-suave">
        ¿Tu empresa aún no tiene cuenta? <Link href="/registro" className="font-semibold text-agua underline underline-offset-4">Regístrate</Link>
      </p>
    </form>
  );
}
