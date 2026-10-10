import type { Metadata } from "next";
import { paginaPropietario } from "@/lib/auth/servidor";
import { cargarCatalogo } from "@/lib/portal/repo";
import { FormularioContacto } from "@/components/portal/FormularioContacto";
import { Titulo } from "@/components/portal/ui";

export const metadata: Metadata = { title: "Nuevo contacto" };

export default async function NuevoContacto({ searchParams }: { searchParams: Promise<{ rut?: string; nombre?: string }> }) {
  const a = await paginaPropietario("/portal/clientes/nuevo");
  if ("noConfigurado" in a) return null;
  const p = await searchParams;
  const { coberturas } = await cargarCatalogo(a.supabase);
  const comunas = coberturas.filter((c) => c.activa).map((c) => c.comuna).sort((x, y) => x.localeCompare(y, "es"));
  return (
    <div className="max-w-3xl">
      <Titulo>Nuevo contacto</Titulo>
      <p className="-mt-3 mb-6 text-marino-suave">Para clientes que piden cotización por WhatsApp, correo o teléfono. No se crea una cuenta: podrás enviarle el PDF directamente.</p>
      <div className="rounded-xl border border-celeste-borde bg-white p-5 sm:p-6">
        <FormularioContacto comunas={comunas} inicial={{
          tipo: "empresa", canal_origen: "whatsapp", razon_social: "", nombre_fantasia: "", nombre_contacto: (p.nombre ?? "").slice(0, 120),
          rut: (p.rut ?? "").slice(0, 14), giro: "", correo: "", telefono: "", direccion: "", comuna: "",
        }} />
      </div>
    </div>
  );
}
