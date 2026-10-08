import type { RespuestaCotizador } from "@/lib/cotizador/servicio";
import { enlaceWhatsApp } from "@/lib/enlaces";

type Fallida = Extract<RespuestaCotizador, { ok: false }>;

/** Explica por qué no se pudo cotizar y qué hacer. Ofrece WhatsApp cuando lo debe resolver una persona. */
export function ErroresCotizacion({ r, whatsapp }: { r: Fallida; whatsapp: string }) {
  const mensajes = r.errores.map((e) => e.mensaje);
  const requierePersona =
    r.tipo === "regla_comercial" && r.errores.some((e) => e.codigo === "REQUIERE_ATENCION_HUMANA" || e.codigo === "FUERA_COBERTURA");
  return (
    <div role="alert" className="rounded-xl border border-error/30 bg-error-fondo p-4 text-sm text-error">
      <p className="font-semibold">No pudimos calcular la cotización</p>
      <ul className="mt-1 list-disc pl-5">
        {[...new Set(mensajes)].map((m) => <li key={m}>{m}</li>)}
      </ul>
      {requierePersona && (
        <a
          href={enlaceWhatsApp(whatsapp, "Hola, necesito una cotización especial para mi empresa.")}
          className="boton boton-whatsapp mt-3"
          target="_blank"
          rel="noopener noreferrer"
        >
          Hablar con un ejecutivo por WhatsApp
        </a>
      )}
    </div>
  );
}
