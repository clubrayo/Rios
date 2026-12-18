import type { Metadata } from "next";
import Link from "next/link";
import { paginaPropietario } from "@/lib/auth/servidor";
import { NoConfigurado } from "@/components/portal/ui";
import { BotonSalir } from "@/components/cuenta/BotonSalir";

export const metadata: Metadata = { title: { default: "Portal", template: "%s · Portal" }, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

const NAV = [
  { href: "/portal", texto: "Inicio" },
  { href: "/portal/pedidos", texto: "Pedidos" },
  { href: "/portal/reparto", texto: "Reparto" },
  { href: "/portal/ventas", texto: "Ventas" },
  { href: "/portal/clientes", texto: "Clientes" },
  { href: "/portal/cotizaciones", texto: "Cotizaciones" },
  { href: "/portal/productos", texto: "Productos" },
  { href: "/portal/solicitudes", texto: "Solicitudes" },
  { href: "/portal/operacion", texto: "Operación" },
  { href: "/portal/flota", texto: "Flota" },
  { href: "/portal/configuracion", texto: "Configuración" },
];

/**
 * Área privada de Mauricio. El layout verifica el rol, pero cada página y cada
 * API lo vuelven a verificar (un layout no basta como control de acceso).
 */
export default async function LayoutPortal({ children }: { children: React.ReactNode }) {
  const acceso = await paginaPropietario("/portal");
  return (
    <div className="min-h-dvh bg-slate-50">
      <header className="bg-marino text-white">
        <div className="contenedor flex flex-wrap items-center justify-between gap-3 py-3">
          <Link href="/portal" className="font-display text-lg font-bold">Ríos de Manantiales · Portal</Link>
          {"usuario" in acceso && (
            <div className="flex items-center gap-3 text-sm">
              <span className="hidden text-white/80 sm:inline">{acceso.usuario.email}</span>
              <BotonSalir className="rounded-md border border-white/40 px-3 py-1.5 font-semibold hover:border-white" />
            </div>
          )}
        </div>
        <nav aria-label="Portal" className="border-t border-white/15">
          <ul className="contenedor flex gap-1 overflow-x-auto py-1 text-sm">
            {NAV.map((n) => (
              <li key={n.href}><Link href={n.href} className="block rounded-md px-3 py-2 whitespace-nowrap hover:bg-white/10">{n.texto}</Link></li>
            ))}
            <li className="ml-auto"><Link href="/" className="block rounded-md px-3 py-2 whitespace-nowrap text-white/70 hover:bg-white/10">Ver sitio</Link></li>
          </ul>
        </nav>
      </header>
      <main id="contenido" className="contenedor py-8">{"noConfigurado" in acceso ? <NoConfigurado /> : children}</main>
    </div>
  );
}
