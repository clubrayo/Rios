import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { contextoSesion } from "@/lib/auth/servidor";
import { FormularioRegistro } from "@/components/cuenta/FormularioRegistro";

// Depende de la sesión de cada visitante: nunca se genera como página estática.
export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Crear cuenta" };

export default async function Registro() {
  const ctx = await contextoSesion();
  if (ctx.usuario) redirect("/cuenta");
  return (
    <div className="contenedor max-w-xl py-14">
      <h1 className="text-4xl font-bold">Crea la cuenta de tu empresa</h1>
      <p className="mt-2 text-marino-suave">
        La necesitas para solicitar cotizaciones formales. Para ver precios referenciales no hace falta: usa el cotizador.
      </p>
      {!ctx.supabase && (
        <p role="note" className="mt-6 rounded-lg bg-aviso px-4 py-3 text-sm text-aviso-texto">El registro aún no está habilitado: falta conectar la base de datos.</p>
      )}
      <div className="mt-8"><FormularioRegistro /></div>
    </div>
  );
}
