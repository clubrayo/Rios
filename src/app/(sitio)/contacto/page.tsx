import type { Metadata } from "next";
import { obtenerFuente } from "@/lib/datos/fuente";
import { telefonoChile } from "@/lib/formato";
import { enlaceWhatsApp } from "@/lib/enlaces";
import { conMayuscula, textoDiasSinReparto, textoHorarioEntrega } from "@/lib/datos/horario-publico";

export const metadata: Metadata = { title: "Contacto" };

export default async function Contacto() {
  const fuente = obtenerFuente();
  const [e, reglas] = await Promise.all([fuente.empresa(), fuente.reglas()]);
  return (
    <div className="contenedor py-12">
      <h1 className="text-4xl font-bold sm:text-5xl">Contacto</h1>
      <p className="mt-3 max-w-2xl text-lg text-marino-suave">La forma más rápida es WhatsApp. También puedes llamarnos o escribirnos un correo.</p>
      <div className="mt-10 grid gap-10 md:grid-cols-2">
        <div className="space-y-6">
          <div>
            <h2 className="text-2xl font-bold">WhatsApp y teléfono</h2>
            <p className="mt-1 font-display text-3xl font-bold tabular-nums">{telefonoChile(e.telefono)}</p>
            <div className="mt-3 flex flex-wrap gap-3">
              <a href={enlaceWhatsApp(e.whatsapp, "Hola, quiero información sobre agua purificada para mi empresa.")} className="boton boton-whatsapp" target="_blank" rel="noopener noreferrer">Escribir por WhatsApp</a>
              <a href={`tel:${e.telefono}`} className="boton boton-secundario">Llamar</a>
            </div>
          </div>
          <div>
            <h2 className="text-2xl font-bold">Correo de ventas</h2>
            <ul className="mt-2 space-y-1">
              {e.correosVentas.map((c) => <li key={c}><a href={`mailto:${c}`} className="text-agua underline underline-offset-4">{c}</a></li>)}
            </ul>
          </div>
        </div>
        <div>
          <h2 className="text-2xl font-bold">Datos de la empresa</h2>
          <dl className="mt-3 space-y-2">
            <div><dt className="text-sm text-marino-suave">Razón social</dt><dd>{e.razonSocial}</dd></div>
            <div><dt className="text-sm text-marino-suave">Dirección</dt><dd>{[e.direccion, e.comuna].filter(Boolean).join(", ")}</dd></div>
            <div><dt className="text-sm text-marino-suave">Entregas</dt><dd>{conMayuscula(textoHorarioEntrega(reglas))}, con {reglas.anticipacionHoras} horas de anticipación. {textoDiasSinReparto(reglas.horarioEntrega)}</dd></div>
          </dl>
        </div>
      </div>
    </div>
  );
}
