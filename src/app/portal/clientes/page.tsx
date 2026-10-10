import type { Metadata } from "next";
import Link from "next/link";
import { paginaPropietario } from "@/lib/auth/servidor";
import { buscarDirectorio } from "@/lib/portal/repo";
import { pareceRut } from "@/lib/portal/contactos";
import { Buscador, TablaClientes } from "@/components/portal/FilaCliente";
import { Titulo } from "@/components/portal/ui";

export const metadata: Metadata = { title: "Clientes" };

export default async function Clientes({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const a = await paginaPropietario("/portal/clientes");
  if ("noConfigurado" in a) return null;
  const q = ((await searchParams).q ?? "").slice(0, 80);
  const filas = await buscarDirectorio(a.supabase, q, 50);
  const nuevo = q ? `/portal/clientes/nuevo?${new URLSearchParams(pareceRut(q) ? { rut: q } : { nombre: q })}` : "/portal/clientes/nuevo";
  return (
    <>
      <Titulo accion={<Link href={nuevo} className="boton boton-primario">Nuevo contacto</Link>}>Clientes y contactos</Titulo>
      <Buscador q={q} />
      <p className="mt-3 mb-4 text-sm text-marino-suave">
        {q ? `${filas.length} resultado(s) para “${q}”.` : "Últimos clientes y contactos actualizados."}{" "}
        Enrolado: tiene cuenta en la web. No enrolado: contacto registrado por WhatsApp, correo o teléfono.
      </p>
      {filas.length ? <TablaClientes filas={filas} /> : (
        <div className="rounded-xl border border-dashed border-celeste-borde bg-white p-6">
          <p className="font-semibold">No encontramos “{q}”.</p>
          <Link href={nuevo} className="boton boton-primario mt-3">Crear contacto con estos datos</Link>
        </div>
      )}
    </>
  );
}
