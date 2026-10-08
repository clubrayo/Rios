"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { enlaceWhatsApp } from "@/lib/enlaces";

/**
 * Burbuja de ayuda. El asistente de cotización con IA todavía NO está activo:
 * la burbuja lo dice y ofrece las dos vías que sí funcionan.
 */
export function BurbujaAyuda({ whatsapp }: { whatsapp: string }) {
  const [abierta, setAbierta] = useState(false);
  const panelId = useId();
  const botonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!abierta) return;
    const cerrar = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setAbierta(false);
        botonRef.current?.focus();
      }
    };
    window.addEventListener("keydown", cerrar);
    return () => window.removeEventListener("keydown", cerrar);
  }, [abierta]);

  return (
    <div className="fixed right-4 bottom-4 z-40 flex flex-col items-end gap-3 print:hidden">
      {abierta && (
        <div id={panelId} role="dialog" aria-label="Ayuda para cotizar" className="w-[min(20rem,calc(100vw-2rem))] rounded-2xl border border-celeste-borde bg-white p-4 shadow-xl">
          <p className="font-display text-lg font-bold">¿Te ayudamos a cotizar?</p>
          <p className="mt-1 text-sm text-marino-suave">
            Nuestro asistente de cotización automática está en preparación y todavía no responde mensajes.
          </p>
          <div className="mt-4 flex flex-col gap-2">
            <Link href="/cotizar" className="boton boton-primario" onClick={() => setAbierta(false)}>Usar el cotizador</Link>
            <a href={enlaceWhatsApp(whatsapp, "Hola, quiero cotizar agua purificada para mi empresa.")} className="boton boton-whatsapp" target="_blank" rel="noopener noreferrer">
              Escribir por WhatsApp
            </a>
          </div>
        </div>
      )}
      <button
        ref={botonRef}
        type="button"
        aria-expanded={abierta}
        aria-controls={panelId}
        onClick={() => setAbierta((v) => !v)}
        className="flex h-14 items-center gap-2 rounded-full bg-marino px-5 font-semibold text-white shadow-lg ring-2 ring-white hover:bg-agua-oscuro"
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5 fill-current">
          <path d="M12 2.5c-.3 0-.6.2-.8.5C9.4 5.7 6 10.4 6 14a6 6 0 0 0 12 0c0-3.6-3.4-8.3-5.2-11-.2-.3-.5-.5-.8-.5Z" />
        </svg>
        {abierta ? "Cerrar" : "Ayuda"}
      </button>
    </div>
  );
}
