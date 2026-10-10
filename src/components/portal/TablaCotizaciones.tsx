import Link from "next/link";
import { clp } from "@/lib/formato";
import type { FilaCotizacionLista } from "@/lib/portal/repo";
import { Estado, fechaCorta } from "./ui";

export function TablaCotizaciones({ filas, conCliente = true }: { filas: FilaCotizacionLista[]; conCliente?: boolean }) {
  if (!filas.length) return <p className="rounded-xl border border-dashed border-celeste-borde bg-white p-6 text-marino-suave">No hay cotizaciones.</p>;
  return (
    <div className="overflow-x-auto rounded-xl border border-celeste-borde bg-white">
      <table className="w-full text-sm">
        <thead className="bg-celeste text-left">
          <tr>
            <th className="px-4 py-2 font-semibold">Folio</th>
            {conCliente && <th className="px-4 py-2 font-semibold">Cliente</th>}
            <th className="px-4 py-2 font-semibold">Estado</th>
            <th className="px-4 py-2 text-right font-semibold">Total</th>
            <th className="hidden px-4 py-2 font-semibold sm:table-cell">Emisión</th>
            <th className="hidden px-4 py-2 font-semibold sm:table-cell">Válida hasta</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-celeste-borde">
          {filas.map((c) => (
            <tr key={c.id} className="hover:bg-celeste/40">
              <td className="px-4 py-2.5 whitespace-nowrap">
                <Link href={`/portal/cotizaciones/${c.id}`} className="font-semibold text-agua hover:underline">
                  {c.folio ? `${c.folio}${c.revision > 1 ? ` rev. ${c.revision}` : ""}` : "Borrador sin folio"}
                </Link>
              </td>
              {conCliente && <td className="px-4 py-2.5">{c.empresas?.razon_social ?? c.empresas?.nombre_contacto ?? "—"}</td>}
              <td className="px-4 py-2.5"><Estado estado={c.estado} /></td>
              <td className="px-4 py-2.5 text-right tabular-nums">{c.total !== null ? clp(c.total) : "—"}</td>
              <td className="hidden px-4 py-2.5 sm:table-cell">{c.fecha_emision ? fechaCorta(c.fecha_emision) : "—"}</td>
              <td className="hidden px-4 py-2.5 sm:table-cell">{c.valida_hasta ? fechaCorta(c.valida_hasta) : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
