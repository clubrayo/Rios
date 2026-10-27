import type { Metadata, Viewport } from "next";
import "@fontsource/zilla-slab/500.css";
import "@fontsource/zilla-slab/700.css";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITIO_URL ?? "http://localhost:3000"),
  title: { default: "Ríos de Manantiales · Agua purificada para empresas", template: "%s · Ríos de Manantiales" },
  description:
    "Bidones de agua purificada de 20 y 10 litros y dispensadores para empresas. Despacho sin costo en Santiago y comunas de la Región Metropolitana.",
  // Mientras el sitio no se publique oficialmente, no debe indexarse.
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { themeColor: "#0e2a5c", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es-CL">
      <body className="min-h-dvh">{children}</body>
    </html>
  );
}
