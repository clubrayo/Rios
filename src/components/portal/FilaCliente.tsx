import Link from "next/link";
import { formatearRut } from "@/lib/chile/rut";
import { ETIQUETA_CANAL } from "@/lib/portal/contactos";
import type { FilaDirectorio } from "@/lib/portal/repo";
import { Etiqueta } from "./ui";

export function TablaClientes({ filas }: { filas: FilaDirectorio[] }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-celeste-borde bg-white">
      <table className="w-full text-sm">
        <thead className="bg-celeste text-left">
          <tr>
            <th className="px-4 py-2 font-semibold">Cliente o contacto</th>
            <th className="px-4 py-2 font-semibold">RUT</th>
            <th className="hidden px-4 py-2 font-semibold md:table-cell">Contacto</th>
            <th className="px-4 py-2 font-semibold">Origen</th>
            <th className="px-4 py-2 font-semibold">Cuenta web</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-celeste-borde">
          {filas.map((f) => (
            <tr key={f.id} className="hover:bg-celeste/40">
              <td className="px-4 py-2.5">
                <Link href={`/portal/clientes/${f.id}`} className="font-semibold text-agua hover:underline">{f.razon_social ?? f.nombre_contacto}</Link>
                {f.razon_social && f.nombre_contacto && <span className="block text-xs text-marino-suave">{f.nombre_contacto}</span>}
              </td>
              <td className="px-4 py-2.5 whitespace-nowrap tabular-nums">{f.rut ? formatearRut(f.rut) : <span className="text-marino-suave">Sin RUT</span>}</td>
              <td className="hidden px-4 py-2.5 md:table-cell">{[f.telefono, f.correo].filter(Boolean).join(" · ") || <span className="text-marino-suave">Sin datos</span>}</td>
              <td className="px-4 py-2.5">{ETIQUETA_CANAL[f.canal_origen]}</td>
              <td className="px-4 py-2.5">{f.enrolado ? <Etiqueta tono="verde">Enrolado</Etiqueta> : <Etiqueta>No enrolado</Etiqueta>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Buscador({ q }: { q: string }) {
  return (
    <form action="/portal/clientes" method="get" role="search" className="flex gap-2">
      <label htmlFor="q" className="sr-only">Buscar por nombre, razón social o RUT</label>
      <input id="q" name="q" defaultValue={q} className="campo" placeholder="Nombre, razón social o RUT (con o sin puntos)" autoComplete="off" />
      <button className="boton boton-primario">Buscar</button>
    </form>
  );
}
