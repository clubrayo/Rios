import type { Metadata } from "next";
import Link from "next/link";
import { paginaPropietario } from "@/lib/auth/servidor";
import { listarCategorias } from "@/lib/productos/repo";
import { leerConfiguracion } from "@/lib/portal/repo";
import { Titulo } from "@/components/portal/ui";
import { FormularioProducto } from "@/components/productos/FormularioProducto";

export const metadata: Metadata = { title: "Nuevo producto" };

export default async function NuevoProducto() {
  const a = await paginaPropietario("/portal/productos/nuevo");
  if ("noConfigurado" in a) return null;
  const [categorias, cfg] = await Promise.all([listarCategorias(a.supabase), leerConfiguracion(a.supabase)]);
  return (
    <>
      <p className="mb-2"><Link href="/portal/productos" className="text-agua underline">← Productos</Link></p>
      <Titulo>Nuevo producto</Titulo>
      <p className="mb-6 max-w-3xl text-marino-suave">Un producto nuevo queda habilitado, pero solo se ofrece en los canales que marques.</p>
      <FormularioProducto producto={null} categorias={categorias} tasaIva={Number(cfg.tasa_iva)} />
    </>
  );
}
