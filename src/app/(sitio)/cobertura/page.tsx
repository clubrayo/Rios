import type { Metadata } from "next";
import Link from "next/link";
import { obtenerFuente } from "@/lib/datos/fuente";
import { describirHorario } from "@/lib/chile/horario-semana";

export const metadata: Metadata = { title: "Cobertura y despacho", description: "Comunas de la Región Metropolitana con reparto y despacho sin costo." };

export default async function Cobertura() {
  const fuente = obtenerFuente();
  const [coberturas, reglas] = await Promise.all([fuente.coberturas(), fuente.reglas()]);
  const comunas = coberturas.filter((c) => c.activa).map((c) => c.comuna).sort((a, b) => a.localeCompare(b, "es"));
  const h = (n: number) => `${String(n).padStart(2, "0")}:00`;
  return (
    <div className="contenedor py-12">
      <h1 className="text-4xl font-bold sm:text-5xl">Cobertura y despacho</h1>
      <dl className="mt-10 grid gap-8 sm:grid-cols-3">
        <div className="border-t-2 border-agua pt-4"><dt className="text-marino-suave">Despacho</dt><dd className="font-display text-3xl font-bold">Sin costo</dd><dd className="mt-1 text-sm">En todas las comunas atendidas</dd></div>
        <div className="border-t-2 border-agua pt-4"><dt className="text-marino-suave">Anticipación</dt><dd className="font-display text-3xl font-bold">{reglas.anticipacionHoras} horas</dd><dd className="mt-1 text-sm">Entre tu pedido y la entrega</dd></div>
        <div className="border-t-2 border-agua pt-4"><dt className="text-marino-suave">Horario de entrega</dt><dd className="mt-1 text-lg font-bold">{describirHorario(reglas.horarioEntrega, true) ?? `${h(reglas.horaInicioEntrega)} a ${h(reglas.horaFinEntrega)}`}</dd><dd className="mt-1 text-sm">Sin reparto en feriados</dd></div>
      </dl>

      <section className="mt-14" aria-labelledby="comunas">
        <h2 id="comunas" className="text-3xl font-bold">Comunas atendidas ({comunas.length})</h2>
        <ul className="mt-6 columns-2 gap-6 sm:columns-3 lg:columns-4">
          {comunas.map((c) => <li key={c} className="break-inside-avoid py-1">{c}</li>)}
        </ul>
        <p className="mt-8 text-marino-suave">
          ¿Tu comuna no está en la lista? <Link href="/contacto" className="font-semibold text-agua underline underline-offset-4">Escríbenos</Link> y lo revisamos.
        </p>
      </section>
    </div>
  );
}
