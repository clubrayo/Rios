"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { enviarJson } from "@/lib/http-cliente";

/** Ejecuta una acción del portal y refresca los datos del servidor solo si la base la guardó. */
export function useAccion() {
  const router = useRouter();
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  async function ejecutar<T = Record<string, unknown>>(url: string, cuerpo: unknown, metodo = "POST"): Promise<(T & { ok?: boolean }) | null> {
    setOcupado(true);
    setError(null);
    setAviso(null);
    const r = await enviarJson<T>(url, metodo, cuerpo);
    setOcupado(false);
    if (!r.datos.ok) {
      setError(r.datos.error ?? "No se pudo completar la acción.");
      return null;
    }
    router.refresh();
    return r.datos;
  }

  return { ejecutar, ocupado, error, setError, aviso, setAviso };
}

export function Mensajes({ error, aviso }: { error: string | null; aviso?: string | null }) {
  return (
    <>
      {error && <p role="alert" className="mt-2 rounded-lg bg-error-fondo px-3 py-2 text-sm text-error">{error}</p>}
      {aviso && <p role="status" className="mt-2 rounded-lg bg-celeste px-3 py-2 text-sm">{aviso}</p>}
    </>
  );
}
