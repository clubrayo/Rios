import type { Metadata } from "next";
import Link from "next/link";
import { paginaRepartidor } from "@/lib/auth/servidor";
import { NoConfigurado } from "@/components/portal/ui";
import { BotonSalir } from "@/components/cuenta/BotonSalir";

export const metadata: Metadata = { title: { default: "Reparto", template: "%s · Reparto" }, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/** Área del repartidor (pensada para el celular). Cada página y API vuelve a verificar el rol. */
export default async function LayoutReparto({ children }: { children: React.ReactNode }) {
  const acceso = await paginaRepartidor("/reparto");
  return (
    <div className="min-h-dvh bg-slate-50">
      <header className="sticky top-0 z-20 bg-marino text-white">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-3 px-4 py-3">
          <Link href="/reparto" className="font-display text-lg font-bold">Mis repartos</Link>
          {"usuario" in acceso && <BotonSalir className="rounded-md border border-white/40 px-3 py-1.5 text-sm font-semibold hover:border-white" />}
        </div>
      </header>
      <main id="contenido" className="mx-auto max-w-2xl px-4 py-6">{"noConfigurado" in acceso ? <NoConfigurado /> : children}</main>
    </div>
  );
}
