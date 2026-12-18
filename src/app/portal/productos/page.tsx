import type { Metadata } from "next";
import Link from "next/link";
import { paginaPropietario } from "@/lib/auth/servidor";
import { listarCategorias, listarProductosAdmin } from "@/lib/productos/repo";
import { filtrarProductos, leerFiltrosProductos, textoDisponibilidad } from "@/lib/productos/esquema";
import { clp } from "@/lib/formato";
import { Etiqueta, Titulo } from "@/components/portal/ui";
import { FormularioCategoria } from "@/components/productos/AccionesCatalogo";

export const metadata: Metadata = { title: "Productos" };

const decimal = (n: number) => n.toLocaleString("es-CL", { maximumFractionDigits: 2 });

export default async function Productos({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const a = await paginaPropietario("/portal/productos");
  if ("noConfigurado" in a) return null;
  const f = leerFiltrosProductos(await searchParams);
  const [todos, categorias] = await Promise.all([listarProductosAdmin(a.supabase), listarCategorias(a.supabase)]);
  const lista = filtrarProductos(todos, f);
  const nombreCat = new Map(categorias.map((c) => [c.codigo, c.nombre]));
  const hayFiltros = f.q || f.categoria || f.estado !== "todos" || f.canal !== "todos";

  return (
    <>
      <Titulo accion={<Link href="/portal/productos/nuevo" className="boton boton-primario">Nuevo producto</Link>}>Productos</Titulo>
      <p className="mb-6 max-w-3xl text-marino-suave">
        Catálogo que usan los pedidos a domicilio (web, vendedores y tú) y las cotizaciones de empresas. Empresas se cotiza en
        <strong> neto + IVA</strong>; domicilio se cobra con <strong>IVA incluido</strong>. Los productos no se eliminan: se deshabilitan,
        y los pedidos y cotizaciones anteriores conservan sus datos.
      </p>

      <form className="mb-6 grid gap-3 rounded-xl border border-celeste-borde bg-white p-4 sm:grid-cols-2 lg:grid-cols-5" role="search">
        <label className="text-sm font-semibold lg:col-span-2">Buscar por nombre o código
          <input name="q" defaultValue={f.q} maxLength={80} className="campo mt-1" placeholder="Ej.: bidón o BID-20" />
        </label>
        <label className="text-sm font-semibold">Categoría
          <select name="categoria" defaultValue={f.categoria ?? ""} className="campo mt-1">
            <option value="">Todas</option>
            {categorias.map((c) => <option key={c.codigo} value={c.codigo}>{c.nombre}</option>)}
          </select>
        </label>
        <label className="text-sm font-semibold">Estado
          <select name="estado" defaultValue={f.estado} className="campo mt-1">
            <option value="todos">Todos</option><option value="habilitados">Habilitados</option><option value="deshabilitados">Deshabilitados</option>
          </select>
        </label>
        <label className="text-sm font-semibold">Canal
          <select name="canal" defaultValue={f.canal} className="campo mt-1">
            <option value="todos">Todos</option><option value="empresas">Empresas</option><option value="domicilio">Domicilio</option><option value="sin_canal">Sin canal</option>
          </select>
        </label>
        <div className="flex gap-2 sm:col-span-2 lg:col-span-5">
          <button className="boton boton-secundario">Filtrar</button>
          {hayFiltros && <Link href="/portal/productos" className="boton boton-secundario">Quitar filtros</Link>}
        </div>
      </form>

      <p className="mb-2 text-sm text-marino-suave" role="status">{lista.length} de {todos.length} productos</p>
      {/* Celular: tarjetas. Escritorio: tabla. */}
      <ul className="space-y-3 md:hidden">
        {lista.map((p) => (
          <li key={p.id} className={`rounded-xl border border-celeste-borde p-4 ${p.activo ? "bg-white" : "bg-slate-50 text-marino-suave"}`}>
            <Link href={`/portal/productos/${p.id}`} className="font-semibold text-agua underline">{p.nombre}</Link>
            <p className="text-xs text-marino-suave">{p.sku}{p.presentacion ? ` · ${p.presentacion}` : ""} · {nombreCat.get(p.categoria) ?? p.categoria}</p>
            <p className="mt-2 text-sm">{p.activo ? (p.ventaEmpresas || p.ventaDomicilio ? textoDisponibilidad(p) : <Etiqueta tono="ambar">Sin canal</Etiqueta>) : <Etiqueta>Deshabilitado</Etiqueta>}</p>
            <dl className="mt-2 grid grid-cols-2 gap-2 text-sm">
              <div><dt className="text-xs text-marino-suave">Empresas (neto)</dt><dd className="tabular-nums">{p.precioNeto === null ? "—" : clp(p.precioNeto)}{p.esPrecioDemo && <span className="ml-1"><Etiqueta tono="ambar">demo</Etiqueta></span>}</dd></div>
              <div><dt className="text-xs text-marino-suave">Domicilio (IVA incl.)</dt><dd className="tabular-nums">{p.precioDomicilio === null ? "—" : clp(p.precioDomicilio)}</dd></div>
            </dl>
            <p className="mt-1 text-xs text-marino-suave">{p.retornable ? "Retornable · " : ""}carga {decimal(p.unidadesCarga)}{p.controlaStock ? ` · stock ${p.stockDisponible}` : ""}</p>
          </li>
        ))}
        {lista.length === 0 && <li className="rounded-xl border border-celeste-borde bg-white p-4 text-center text-marino-suave">No hay productos con esos filtros.</li>}
      </ul>
      <div className="hidden overflow-x-auto rounded-xl border border-celeste-borde bg-white md:block">
        <table className="w-full min-w-[50rem] text-sm">
          <thead className="bg-celeste/60 text-left">
            <tr>
              <th className="px-3 py-2">Producto</th><th className="px-3 py-2">Categoría</th><th className="px-3 py-2">Disponible en</th>
              <th className="px-3 py-2 text-right">Empresas (neto)</th><th className="px-3 py-2 text-right">Domicilio (IVA incl.)</th><th className="px-3 py-2">Operación</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-celeste-borde">
            {lista.map((p) => (
              <tr key={p.id} className={p.activo ? "" : "bg-slate-50 text-marino-suave"}>
                <td className="px-3 py-2">
                  <Link href={`/portal/productos/${p.id}`} className="font-semibold text-agua underline">{p.nombre}</Link>
                  <span className="block text-xs text-marino-suave">{p.sku}{p.presentacion ? ` · ${p.presentacion}` : ""}</span>
                </td>
                <td className="px-3 py-2">{nombreCat.get(p.categoria) ?? p.categoria}</td>
                <td className="px-3 py-2">{p.activo ? (p.ventaEmpresas || p.ventaDomicilio ? textoDisponibilidad(p) : <Etiqueta tono="ambar">Sin canal</Etiqueta>) : <Etiqueta>Deshabilitado</Etiqueta>}</td>
                <td className="px-3 py-2 text-right tabular-nums">{p.precioNeto === null ? "—" : clp(p.precioNeto)}{p.esPrecioDemo && <span className="ml-1"><Etiqueta tono="ambar">demo</Etiqueta></span>}</td>
                <td className="px-3 py-2 text-right tabular-nums">{p.precioDomicilio === null ? "—" : clp(p.precioDomicilio)}</td>
                <td className="px-3 py-2 text-xs">
                  {p.retornable ? "Retornable · " : ""}carga {decimal(p.unidadesCarga)}{p.controlaStock ? ` · stock ${p.stockDisponible}` : ""}
                </td>
              </tr>
            ))}
            {lista.length === 0 && <tr><td colSpan={6} className="px-3 py-6 text-center text-marino-suave">No hay productos con esos filtros.</td></tr>}
          </tbody>
        </table>
      </div>

      <section className="mt-10 rounded-xl border border-celeste-borde bg-white p-5" aria-labelledby="t-categorias">
        <h2 id="t-categorias" className="text-xl font-bold">Categorías</h2>
        <p className="mt-1 text-sm text-marino-suave">
          “Cuenta para el mínimo de bidones”: sus unidades suman para el pedido mínimo (4 a domicilio, 10 empresas). Las categorías no se borran: se desactivan y dejan de ofrecerse para productos nuevos.
        </p>
        <div className="mt-2">{categorias.map((c) => <FormularioCategoria key={c.codigo} categoria={c} />)}</div>
        <div className="mt-3"><FormularioCategoria categoria={null} /></div>
      </section>
    </>
  );
}
