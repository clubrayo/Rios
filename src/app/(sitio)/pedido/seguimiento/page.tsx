import type { Metadata } from "next";
import { Seguimiento } from "@/components/domicilio/Seguimiento";

export const metadata: Metadata = { title: "Seguimiento de pedido", robots: { index: false, follow: false } };

/**
 * El número y el token viajan en el fragmento (#n=…&t=…): el navegador no los envía al
 * servidor en la URL ni en el encabezado Referer. La consulta se hace por POST.
 */
export default function PaginaSeguimiento() {
  return (
    <div className="contenedor max-w-3xl py-12">
      <h1 className="text-4xl font-bold">Tu pedido</h1>
      <div className="mt-8"><Seguimiento /></div>
    </div>
  );
}
