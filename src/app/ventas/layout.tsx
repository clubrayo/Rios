import type { Metadata } from "next";
import Link from "next/link";
import { paginaVendedor } from "@/lib/auth/servidor";
import { NoConfigurado } from "@/components/portal/ui";
import { BotonSalir } from "@/components/cuenta/BotonSalir";

export const metadata: Metadata = { title: { default: "Ventas", template: "%s · Ventas" }, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/**
 * Área privada de cada vendedor. El layout verifica el rol, pero cada página y cada API
 * lo vuelven a verificar, y la base solo entrega sus propios pedidos y comisiones (RLS).
 */
export default async function LayoutVentas({ children }: { children: React.ReactNode }) {
  const acceso = await paginaVendedor("/ventas");
  return (
    <div className="min-h-dvh bg-slate-50">
      <header className="bg-marino text-white">
        <div className="contenedor flex flex-wrap items-center justify-between gap-3 py-3">
          <Link href="/ventas" className="font-display text-lg font-bold">Ríos de Manantiales · Ventas</Link>
          {"usuario" in acceso && (
            <div className="flex items-center gap-3 text-sm">
              <span className="hidden text-white/80 sm:inline">{acceso.usuario.email}</span>
              <BotonSalir className="rounded-md border border-white/40 px-3 py-1.5 font-semibold hover:border-white" />
            </div>
          )}
        </div>
        <nav aria-label="Ventas" className="border-t border-white/15">
          <ul className="contenedor flex gap-1 overflow-x-auto py-1 text-sm">
            <li><Link href="/ventas" className="block rounded-md px-3 py-2 whitespace-nowrap hover:bg-white/10">Mi tablero</Link></li>
            <li><Link href="/ventas/nuevo" className="block rounded-md px-3 py-2 whitespace-nowrap hover:bg-white/10">Nuevo pedido</Link></li>
          </ul>
        </nav>
      </header>
      <main id="contenido" className="contenedor py-8">{"noConfigurado" in acceso ? <NoConfigurado /> : children}</main>
    </div>
  );
}
