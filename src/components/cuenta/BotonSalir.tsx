"use client";

import { enviarJson } from "@/lib/http-cliente";

export function BotonSalir({ className = "boton boton-secundario" }: { className?: string }) {
  return (
    <button type="button" className={className} onClick={async () => {
      await enviarJson("/api/auth/salir", "POST");
      window.location.assign("/");
    }}>
      Cerrar sesión
    </button>
  );
}
