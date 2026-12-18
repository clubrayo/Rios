import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { paginaPropietario } from "@/lib/auth/servidor";
import { historialPrecios, listarCategorias, nombresPropietarios, obtenerProductoAdmin } from "@/lib/productos/repo";
import { leerConfiguracion } from "@/lib/portal/repo";
import { ETIQUETA_CAMPO_PRECIO, textoDisponibilidad } from "@/lib/productos/esquema";
import { clp } from "@/lib/formato";
import { Etiqueta, Titulo, fechaHora } from "@/components/portal/ui";
import { FormularioProducto } from "@/components/productos/FormularioProducto";
import { BotonEstadoProducto } from "@/components/productos/AccionesCatalogo";

export const metadata: Metadata = { title: "Producto" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const valor = (campo: string, v: number | null) => (v === null ? "—" : campo === "es_precio_demo" ? (v ? "Sí" : "No") : clp(v));

export default async function ProductoDetalle({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const a = await paginaPropietario(`/portal/productos/${id}`);
  if ("noConfigurado" in a) return null;
  const p = await obtenerProductoAdmin(a.supabase, id);
  if (!p) notFound();
  const [categorias, cfg, cambios, nombres] = await Promise.all([
    listarCategorias(a.supabase), leerConfiguracion(a.supabase), historialPrecios(a.supabase, id), nombresPropietarios(a.supabase),
  ]);
  return (
    <>
      <p className="mb-2"><Link href="/portal/productos" className="text-agua underline">← Productos</Link></p>
      <Titulo accion={<BotonEstadoProducto id={p.id} activo={p.activo} nombre={p.nombre} />}>{p.nombre}</Titulo>
      <p className="mb-6 flex flex-wrap items-center gap-2 text-sm">
        <span className="font-semibold">{p.sku}</span>
        {p.activo ? <Etiqueta tono="verde">Habilitado</Etiqueta> : <Etiqueta>Deshabilitado</Etiqueta>}
        <span className="text-marino-suave">{textoDisponibilidad(p)}</span>
      </p>
      <FormularioProducto producto={p} categorias={categorias} tasaIva={Number(cfg.tasa_iva)} />

      <section className="mt-10 rounded-xl border border-celeste-borde bg-white p-5" aria-labelledby="t-historial">
        <h2 id="t-historial" className="text-xl font-bold">Historial de precios</h2>
        {cambios.length === 0 ? <p className="mt-2 text-sm text-marino-suave">Sin cambios registrados.</p> : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[40rem] text-sm">
              <thead className="text-left"><tr><th className="py-1 pr-3">Fecha</th><th className="py-1 pr-3">Precio</th><th className="py-1 pr-3 text-right">Anterior</th><th className="py-1 pr-3 text-right">Nuevo</th><th className="py-1">Usuario</th></tr></thead>
              <tbody className="divide-y divide-celeste-borde">
                {cambios.map((c) => (
                  <tr key={c.id}>
                    <td className="py-1.5 pr-3 whitespace-nowrap">{fechaHora(c.cambiadoEn)}</td>
                    <td className="py-1.5 pr-3">{ETIQUETA_CAMPO_PRECIO[c.campo] ?? c.campo}</td>
                    <td className="py-1.5 pr-3 text-right tabular-nums">{valor(c.campo, c.valorAnterior)}</td>
                    <td className="py-1.5 pr-3 text-right tabular-nums">{valor(c.campo, c.valorNuevo)}</td>
                    <td className="py-1.5">{c.cambiadoPor ? nombres.get(c.cambiadoPor) ?? "Usuario del portal" : "Carga inicial o sistema"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
