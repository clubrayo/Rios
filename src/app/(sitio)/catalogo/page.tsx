import type { Metadata } from "next";
import Link from "next/link";
import { obtenerFuente } from "@/lib/datos/fuente";
import { clp } from "@/lib/formato";
import type { ProductoCatalogo } from "@/lib/datos/tipos";
import { agruparPorCategoria, categoriasConPrecioDemo } from "@/lib/datos/publico";
import { disponibleEmpresas } from "@/lib/pricing/types";

// El catálogo se administra en Portal › Productos: se lee en cada visita para mostrar productos, canales y precios vigentes.
export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Catálogo", description: "Bidones de 20 y 10 litros y dispensadores para empresas." };

function Producto({ p }: { p: ProductoCatalogo }) {
  return (
    <li className="grid gap-2 py-6 sm:grid-cols-[minmax(0,1fr)_auto] sm:gap-8">
      <div>
        <h3 className="text-2xl font-bold">{p.nombre}</h3>
        <p className="mt-1">{p.descripcion}</p>
        <p className="mt-1 text-sm text-marino-suave">Recomendado para: {p.usoSugerido}</p>
      </div>
      <div className="sm:text-right">
        <p className="font-display text-2xl font-bold tabular-nums">{p.precioNeto !== null ? clp(p.precioNeto) : "Por confirmar"}</p>
        <p className="text-sm text-marino-suave">neto + IVA {p.esPrecioDemo && <span className="ml-1 rounded bg-aviso px-1.5 py-0.5 text-xs font-semibold text-aviso-texto">demo</span>}</p>
        <Link href={`/cotizar?${p.id}=1`} className="boton boton-secundario mt-3">Cotizar</Link>
      </div>
    </li>
  );
}

export default async function Catalogo() {
  const productos = (await obtenerFuente().productos()).filter(disponibleEmpresas);
  const pendientes = categoriasConPrecioDemo(productos);
  const grupos = agruparPorCategoria(productos);
  return (
    <div className="contenedor py-12">
      <h1 className="text-4xl font-bold sm:text-5xl">Catálogo</h1>
      <p className="mt-3 max-w-2xl text-lg text-marino-suave">
        Todos los precios son netos; al cotizar se agrega el IVA de 19 %. El despacho no tiene costo en las comunas que atendemos.
      </p>
      {pendientes && (
        <p className="mt-4 max-w-2xl rounded-lg bg-aviso px-4 py-3 text-sm text-aviso-texto">
          Los precios de {pendientes} son de demostración y todavía no corresponden a los vigentes. Están marcados con la etiqueta “demo”.
        </p>
      )}
      {grupos.map((g) => (
        <section key={g.titulo} className="mt-12" aria-labelledby={`g-${g.titulo}`}>
          <h2 id={`g-${g.titulo}`} className="border-b-2 border-agua pb-2 text-3xl font-bold">{g.titulo}</h2>
          <ul className="divide-y divide-celeste-borde">{g.lista.map((p) => <Producto key={p.id} p={p} />)}</ul>
        </section>
      ))}
    </div>
  );
}
