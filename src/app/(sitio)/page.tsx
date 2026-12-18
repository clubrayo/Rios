import Link from "next/link";
import { obtenerFuente } from "@/lib/datos/fuente";
import { catalogoPublico, categoriasConPrecioDemo } from "@/lib/datos/publico";
import { clp } from "@/lib/formato";
import { CotizadorRapido } from "@/components/cotizador/CotizadorRapido";
import { textoHorarioEntrega } from "@/lib/datos/horario-publico";

// El catálogo se administra en Portal › Productos: se lee en cada visita para mostrar productos, canales y precios vigentes.
export const dynamic = "force-dynamic";

const PASOS = [
  { titulo: "Cotiza", texto: "Elige formatos, cantidad y comuna. Ves el total con IVA al instante." },
  { titulo: "Confirma", texto: "Envíanos el pedido con al menos 24 horas de anticipación." },
  { titulo: "Recibe", texto: "Despachamos sin costo en tu dirección, el día y horario de reparto acordados." },
];

const SEGMENTOS = [
  {
    titulo: "Oficinas",
    texto: "Bidones de 20 litros con dispensador de pedestal o sobremesa para equipos de trabajo y salas de reunión.",
  },
  {
    titulo: "Comercios",
    texto: "Formatos de 20 y 10 litros para locales, salas de espera y atención de público.",
  },
  {
    titulo: "Otras empresas",
    texto: "Talleres, bodegas, centros de distribución y cualquier lugar de trabajo en las comunas que atendemos.",
  },
];

export default async function Inicio() {
  const fuente = obtenerFuente();
  const [{ productos, comunas }, reglas] = await Promise.all([catalogoPublico(fuente), fuente.reglas()]);
  const horario = textoHorarioEntrega(reglas);
  const bidones = productos.filter((p) => p.categoria === "bidon");
  const dispensadores = productos.filter((p) => p.categoria === "dispensador");
  const pendientes = categoriasConPrecioDemo(productos);

  return (
    <>
      <section className="bg-celeste">
        <div className="contenedor grid items-center gap-10 py-12 sm:py-16 lg:grid-cols-[minmax(0,1fr)_25rem] lg:gap-16">
          <div>
            <h1 className="text-4xl font-bold sm:text-5xl lg:text-[3.5rem]">Agua purificada para tu empresa, con despacho sin costo en {comunas.length} comunas de la Región Metropolitana</h1>
            <p className="mt-5 max-w-xl text-lg text-marino-suave">
              Bidones de 20 y 10 litros y dispensadores. Pide con {reglas.anticipacionHoras} horas de anticipación y recibe {horario}.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/cotizar" className="boton boton-primario text-lg">Cotizar pedido</Link>
              <Link href="/catalogo" className="boton boton-secundario text-lg">Ver catálogo</Link>
            </div>
          </div>
          <CotizadorRapido bidones={bidones} comunas={comunas} />
        </div>
      </section>

      <section className="contenedor py-16" aria-labelledby="pasos">
        <h2 id="pasos" className="text-3xl font-bold">Cómo pedir</h2>
        <ol className="mt-8 grid gap-8 sm:grid-cols-3">
          {PASOS.map((p, i) => (
            <li key={p.titulo} className="border-t-2 border-agua pt-4">
              <span className="font-display text-5xl font-bold text-celeste-borde" aria-hidden="true">{i + 1}</span>
              <h3 className="mt-1 text-2xl font-bold">{p.titulo}</h3>
              <p className="mt-2 text-marino-suave">{p.texto}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="border-y border-celeste-borde bg-white" aria-labelledby="formatos">
        <div className="contenedor py-16">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <h2 id="formatos" className="text-3xl font-bold">Formatos</h2>
            <Link href="/catalogo" className="font-semibold text-agua underline-offset-4 hover:underline">Ver catálogo completo</Link>
          </div>
          <div className="mt-8 grid gap-10 lg:grid-cols-2">
            <div>
              <h3 className="text-xl font-bold">Bidones</h3>
              <ul className="mt-3 divide-y divide-celeste-borde">
                {bidones.map((b) => (
                  <li key={b.id} className="flex items-baseline justify-between gap-4 py-3">
                    <span>{b.nombre}</span>
                    <span className="shrink-0 tabular-nums text-marino-suave">{b.precioNeto !== null ? `${clp(b.precioNeto)} + IVA` : "Por confirmar"}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h3 className="text-xl font-bold">Dispensadores</h3>
              <ul className="mt-3 divide-y divide-celeste-borde">
                {dispensadores.map((d) => (
                  <li key={d.id} className="flex items-baseline justify-between gap-4 py-3">
                    <span>{d.nombre}</span>
                    <span className="shrink-0 tabular-nums text-marino-suave">{d.precioNeto !== null ? `${clp(d.precioNeto)} + IVA` : "Por confirmar"}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
          {pendientes && (
            <p className="mt-6 text-sm text-aviso-texto">
              Los precios de {pendientes} son de demostración y serán reemplazados por los vigentes.
            </p>
          )}
        </div>
      </section>

      <section id="soluciones" className="contenedor py-16" aria-labelledby="para-quien">
        <h2 id="para-quien" className="text-3xl font-bold">Para cada lugar de trabajo</h2>
        <div className="mt-8 grid gap-8 md:grid-cols-3">
          {SEGMENTOS.map((s) => (
            <div key={s.titulo}>
              <h3 className="text-2xl font-bold">{s.titulo}</h3>
              <p className="mt-2 text-marino-suave">{s.texto}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="contenedor" aria-labelledby="modalidad">
        <div className="grid gap-8 rounded-2xl bg-marino p-8 text-white sm:p-10 md:grid-cols-2">
          <div>
            <h2 id="modalidad" className="text-3xl font-bold">Compra puntual o suministro recurrente</h2>
            <p className="mt-3 text-white/85">
              Pide cuando lo necesites o indica una frecuencia semanal, quincenal o mensual al cotizar. Coordinamos contigo las entregas siguientes.
            </p>
          </div>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center md:justify-end">
            <Link href="/cotizar" className="boton bg-white text-marino hover:bg-celeste">Cotizar suministro</Link>
            <Link href="/cobertura" className="boton border border-white/40 text-white hover:border-white">Ver cobertura</Link>
          </div>
        </div>
      </section>
    </>
  );
}
