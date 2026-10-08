import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Portal de clientes" };

export default function Portal() {
  return (
    <div className="contenedor max-w-2xl py-16">
      <h1 className="text-4xl font-bold sm:text-5xl">Portal de clientes</h1>
      <p className="mt-4 text-lg text-marino-suave">
        El portal está en desarrollo y todavía no permite ingresar. Cuando esté disponible podrás revisar las cotizaciones,
        los pedidos, las entregas y los documentos de tu empresa.
      </p>
      <p className="mt-4 text-lg text-marino-suave">Mientras tanto, cotiza en el sitio y confirma tu pedido con nuestro equipo.</p>
      <div className="mt-8 flex flex-wrap gap-3">
        <Link href="/cotizar" className="boton boton-primario">Cotizar pedido</Link>
        <Link href="/contacto" className="boton boton-secundario">Contactar a ventas</Link>
      </div>
    </div>
  );
}
