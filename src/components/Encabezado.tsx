import Image from "next/image";
import Link from "next/link";
import type { DatosEmpresa } from "@/lib/datos/tipos";
import { enlaceWhatsApp } from "@/lib/enlaces";

export const NAVEGACION = [
  { href: "/domicilio", texto: "Pedir a domicilio" },
  { href: "/catalogo", texto: "Catálogo" },
  { href: "/cotizar", texto: "Cotizar" },
  { href: "/cobertura", texto: "Cobertura" },
  { href: "/preguntas-frecuentes", texto: "Preguntas frecuentes" },
  { href: "/contacto", texto: "Contacto" },
];

export function Encabezado({ empresa }: { empresa: DatosEmpresa }) {
  return (
    <header className="border-b border-celeste-borde bg-white">
      <div className="contenedor flex items-center justify-between gap-4 py-3">
        <Link href="/" className="flex items-center gap-3 no-underline" aria-label={`${empresa.nombreFantasia}, inicio`}>
          <Image src="/logo.png" alt="" width={52} height={52} priority className="h-12 w-12 sm:h-13 sm:w-13" />
          <span className="font-display text-lg font-bold leading-tight sm:text-xl">
            Ríos de Manantiales
            <span className="block font-sans text-xs font-normal text-marino-suave">Agua purificada para empresas</span>
          </span>
        </Link>

        <nav aria-label="Principal" className="hidden xl:block">
          <ul className="flex items-center gap-4 text-[0.95rem] font-medium whitespace-nowrap">
            {NAVEGACION.map((n) => (
              <li key={n.href}>
                <Link href={n.href} className="hover:text-agua">{n.texto}</Link>
              </li>
            ))}
          </ul>
        </nav>

        <div className="hidden items-center gap-2 xl:flex">
          <Link href="/ingresar" className="boton boton-secundario">Ingresar</Link>
          <a href={enlaceWhatsApp(empresa.whatsapp)} className="boton boton-whatsapp" target="_blank" rel="noopener noreferrer">WhatsApp</a>
        </div>

        {/* Menú móvil sin JavaScript */}
        <details className="relative xl:hidden">
          <summary className="boton boton-secundario list-none [&::-webkit-details-marker]:hidden" aria-label="Abrir menú">
            Menú
          </summary>
          <div className="absolute right-0 z-30 mt-2 w-64 rounded-xl border border-celeste-borde bg-white p-2 shadow-lg">
            <ul className="flex flex-col">
              {NAVEGACION.map((n) => (
                <li key={n.href}>
                  <Link href={n.href} className="block rounded-md px-3 py-2.5 hover:bg-celeste">{n.texto}</Link>
                </li>
              ))}
              <li><Link href="/ingresar" className="block rounded-md px-3 py-2.5 hover:bg-celeste">Ingresar o registrarse</Link></li>
              <li>
                <a href={enlaceWhatsApp(empresa.whatsapp)} className="block rounded-md px-3 py-2.5 font-semibold text-[#116d3b] hover:bg-celeste" target="_blank" rel="noopener noreferrer">
                  Escribir por WhatsApp
                </a>
              </li>
            </ul>
          </div>
        </details>
      </div>
    </header>
  );
}
