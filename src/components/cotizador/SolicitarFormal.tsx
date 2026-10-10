"use client";

import Link from "next/link";
import { useState } from "react";
import type { SolicitudPublica } from "@/lib/cotizador/servicio";
import { enviarJson } from "@/lib/http-cliente";

/**
 * Pide una cotización formal. Exige cuenta: sin sesión lleva al ingreso y vuelve
 * al cotizador con el mismo pedido. La cotización formal la emite Mauricio.
 */
export function SolicitarFormal({ solicitud }: { solicitud: SolicitudPublica }) {
  const [estado, setEstado] = useState<"listo" | "enviando" | "enviada" | { error: string; enlace?: { href: string; texto: string } }>("listo");

  async function solicitar() {
    setEstado("enviando");
    const r = await enviarJson("/api/cuenta/solicitudes", "POST", { solicitud });
    if (r.estado === 201) return setEstado("enviada");
    if (r.estado === 401) {
      const vuelta = `/cotizar?${new URLSearchParams({
        ...Object.fromEntries(solicitud.lineas.map((l) => [l.productoId, String(l.cantidad)])),
        comuna: solicitud.comuna,
      }).toString()}`;
      window.location.assign(`/ingresar?siguiente=${encodeURIComponent(vuelta)}`);
      return;
    }
    if (r.estado === 409) return setEstado({ error: r.datos.error ?? "Completa los datos de tu empresa.", enlace: { href: "/cuenta", texto: "Completar mis datos" } });
    setEstado({ error: r.datos.error ?? "No pudimos enviar la solicitud." });
  }

  if (estado === "enviada") {
    return (
      <p role="status" className="rounded-lg bg-celeste px-3 py-2 text-sm">
        <strong>Solicitud enviada.</strong> Te enviaremos la cotización formal en PDF. Puedes revisar su estado en <Link href="/cuenta" className="font-semibold text-agua underline">Mi cuenta</Link>.
      </p>
    );
  }
  return (
    <div>
      <button type="button" onClick={solicitar} disabled={estado === "enviando"} className="boton boton-primario w-full">
        {estado === "enviando" ? "Enviando…" : "Solicitar cotización formal"}
      </button>
      <p className="mt-1 text-xs text-marino-suave">Requiere una cuenta de cliente.</p>
      {typeof estado === "object" && (
        <p role="alert" className="mt-2 text-sm text-error">
          {estado.error} {estado.enlace && <Link href={estado.enlace.href} className="font-semibold underline">{estado.enlace.texto}</Link>}
        </p>
      )}
    </div>
  );
}
