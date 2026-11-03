import Link from "next/link";
import type { DatosEmpresa } from "@/lib/datos/tipos";
import { formatearRut } from "@/lib/chile/rut";
import { telefonoChile } from "@/lib/formato";
import { NAVEGACION } from "./Encabezado";

export function Pie({ empresa, horarioEntrega }: { empresa: DatosEmpresa; horarioEntrega: string }) {
  return (
    <footer className="mt-20 bg-marino text-white">
      <div className="contenedor grid gap-10 pt-12 pb-24 sm:grid-cols-2 lg:grid-cols-3 lg:pb-12">
        <div>
          <p className="font-display text-xl font-bold">{empresa.nombreFantasia}</p>
          <p className="mt-2 text-sm text-white/80">{empresa.razonSocial}</p>
          <p className="text-sm text-white/80">RUT {formatearRut(empresa.rut)}</p>
          <p className="text-sm text-white/80">{empresa.giro}</p>
        </div>
        <div className="text-sm">
          <p className="font-semibold">Contacto</p>
          <ul className="mt-2 space-y-1 text-white/85">
            <li><a href={`tel:${empresa.telefono}`} className="hover:underline">{telefonoChile(empresa.telefono)}</a></li>
            {empresa.correosVentas.map((c) => (
              <li key={c}><a href={`mailto:${c}`} className="hover:underline">{c}</a></li>
            ))}
            <li>{[empresa.direccion, empresa.comuna].filter(Boolean).join(", ")}</li>
            <li>Atención y entregas: {horarioEntrega}, excepto feriados</li>
          </ul>
        </div>
        <nav aria-label="Pie de página" className="text-sm">
          <p className="font-semibold">Sitio</p>
          <ul className="mt-2 space-y-1 text-white/85">
            {NAVEGACION.map((n) => (
              <li key={n.href}><Link href={n.href} className="hover:underline">{n.texto}</Link></li>
            ))}
            <li><Link href="/ingresar" className="hover:underline">Ingresar o registrarse</Link></li>
          </ul>
        </nav>
      </div>
    </footer>
  );
}
