"use client";

import { useCallback, useRef, useState } from "react";
import type { RespuestaCotizador, SolicitudPublica } from "@/lib/cotizador/servicio";

type Estado =
  | { fase: "inicial" }
  | { fase: "cargando"; anterior?: RespuestaCotizador }
  | { fase: "listo"; respuesta: RespuestaCotizador }
  | { fase: "error"; mensaje: string };

/** Envía la solicitud a /api/cotizar. Descarta respuestas de solicitudes antiguas. */
export function useCotizacion() {
  const [estado, setEstado] = useState<Estado>({ fase: "inicial" });
  const ultima = useRef(0);

  const solicitar = useCallback(async (solicitud: SolicitudPublica) => {
    const id = ++ultima.current;
    setEstado((e) => ({ fase: "cargando", anterior: e.fase === "listo" ? e.respuesta : e.fase === "cargando" ? e.anterior : undefined }));
    try {
      const res = await fetch("/api/cotizar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(solicitud),
      });
      const datos = await res.json();
      if (id !== ultima.current) return;
      if (res.status === 429) setEstado({ fase: "error", mensaje: datos.mensaje });
      else setEstado({ fase: "listo", respuesta: datos as RespuestaCotizador });
    } catch {
      if (id !== ultima.current) return;
      setEstado({ fase: "error", mensaje: "No pudimos conectar con el servidor. Revisa tu conexión e inténtalo de nuevo." });
    }
  }, []);

  return { estado, solicitar };
}
