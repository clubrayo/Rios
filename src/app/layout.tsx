import type { Metadata, Viewport } from "next";
import "@fontsource/zilla-slab/500.css";
import "@fontsource/zilla-slab/700.css";
import "./globals.css";
import { obtenerFuente } from "@/lib/datos/fuente";
import { categoriasConPrecioDemo } from "@/lib/datos/publico";
import { Encabezado } from "@/components/Encabezado";
import { Pie } from "@/components/Pie";
import { AvisoDemo } from "@/components/AvisoDemo";
import { BurbujaAyuda } from "@/components/BurbujaAyuda";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITIO_URL ?? "http://localhost:3000"),
  title: { default: "Ríos de Manantiales · Agua purificada para empresas", template: "%s · Ríos de Manantiales" },
  description:
    "Bidones de agua purificada de 20 y 10 litros y dispensadores para empresas. Despacho sin costo en la Región Metropolitana.",
  // Mientras el sitio está en modo demostración no debe indexarse.
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { themeColor: "#0e2a5c", width: "device-width", initialScale: 1 };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const fuente = obtenerFuente();
  const [empresa, productos] = await Promise.all([fuente.empresa(), fuente.productos()]);
  const preciosPendientes = categoriasConPrecioDemo(productos.filter((p) => p.activo));
  return (
    <html lang="es-CL">
      <body className="min-h-dvh">
        <a href="#contenido" className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded focus:bg-white focus:px-3 focus:py-2">
          Saltar al contenido
        </a>
        {fuente.modo === "demo" && <AvisoDemo preciosPendientes={preciosPendientes} />}
        <Encabezado empresa={empresa} />
        <main id="contenido">{children}</main>
        <Pie empresa={empresa} />
        <BurbujaAyuda whatsapp={empresa.whatsapp} />
      </body>
    </html>
  );
}
