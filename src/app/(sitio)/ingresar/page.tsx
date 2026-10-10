import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { contextoSesion } from "@/lib/auth/servidor";
import { destinoSeguro } from "@/lib/auth/acceso";
import { FormularioIngreso } from "@/components/cuenta/FormularioIngreso";

// Depende de la sesión de cada visitante: nunca se genera como página estática.
export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Ingresar" };

export default async function Ingresar({ searchParams }: { searchParams: Promise<{ siguiente?: string; error?: string }> }) {
  const p = await searchParams;
  const ctx = await contextoSesion();
  if (ctx.usuario) redirect(ctx.esPropietario ? destinoSeguro(p.siguiente, "/portal") : "/cuenta");
  return (
    <div className="contenedor max-w-md py-14">
      <h1 className="text-4xl font-bold">Ingresar</h1>
      <p className="mt-2 text-marino-suave">Con tu cuenta puedes solicitar cotizaciones formales para tu empresa.</p>
      {!ctx.supabase && (
        <p role="note" className="mt-6 rounded-lg bg-aviso px-4 py-3 text-sm text-aviso-texto">
          El ingreso aún no está habilitado: falta conectar la base de datos.
        </p>
      )}
      {p.error === "confirmacion" && <p role="alert" className="mt-6 rounded-lg bg-error-fondo px-4 py-3 text-sm text-error">El enlace de confirmación no es válido o ya venció.</p>}
      <div className="mt-8"><FormularioIngreso siguiente={p.siguiente ?? null} /></div>
    </div>
  );
}
