import type { CotizacionPublica as Cotizacion } from "@/lib/cotizador/servicio";
import { clp, fechaLarga } from "@/lib/formato";

const FRECUENCIA: Record<Cotizacion["frecuencia"], string> = {
  puntual: "Compra puntual",
  semanal: "Suministro semanal",
  quincenal: "Suministro quincenal",
  mensual: "Suministro mensual",
};

function Fila({ etiqueta, valor, fuerte = false }: { etiqueta: string; valor: string; fuerte?: boolean }) {
  return (
    <div className={`flex justify-between gap-4 ${fuerte ? "text-lg font-bold" : ""}`}>
      <dt>{etiqueta}</dt>
      <dd className="tabular-nums">{valor}</dd>
    </div>
  );
}

/** Detalle de una cotización calculada por el servidor, con formato de guía de despacho. */
export function ResumenCotizacion({ c, compacto = false }: { c: Cotizacion; compacto?: boolean }) {
  return (
    <div>
      <div className="px-5 pt-5 pb-4 sm:px-6">
        <table className="w-full text-sm">
          <caption className="sr-only">Productos cotizados</caption>
          <thead className={compacto ? "sr-only" : "text-left text-marino-suave"}>
            <tr>
              <th scope="col" className="pb-2 font-medium">Producto</th>
              <th scope="col" className="hidden pb-2 pl-4 text-right font-medium whitespace-nowrap sm:table-cell">Precio neto</th>
              <th scope="col" className="pb-2 pl-4 text-right font-medium whitespace-nowrap">Total neto</th>
            </tr>
          </thead>
          <tbody>
            {c.lineas.map((l) => (
              <tr key={l.productoId} className="align-top">
                <td className="py-1 pr-2">
                  <span className="font-semibold tabular-nums">{l.cantidad} ×</span> {l.nombre}
                  <span className="block text-marino-suave sm:hidden">{clp(l.precioUnitarioNeto)} neto c/u</span>
                  {l.descuentoPorcentaje > 0 && <span className="block text-hoja">Descuento {l.descuentoPorcentaje} %</span>}
                </td>
                <td className="hidden py-1 pl-4 text-right tabular-nums sm:table-cell">{clp(l.precioUnitarioNeto)}</td>
                <td className="py-1 pl-4 text-right tabular-nums">{clp(l.totalLineaNeto)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="ticket-corte" aria-hidden="true" />

      <dl className="space-y-1 px-5 py-4 text-sm sm:px-6">
        <Fila etiqueta="Subtotal neto" valor={clp(c.subtotalNeto)} />
        {c.descuentoNeto > 0 && <Fila etiqueta="Descuento por volumen" valor={`−${clp(c.descuentoNeto)}`} />}
        <Fila etiqueta={`Despacho a ${c.comuna}`} valor={c.despachoNeto === 0 ? "Sin costo" : clp(c.despachoNeto)} />
        <Fila etiqueta="Neto" valor={clp(c.netoAfecto)} />
        <Fila etiqueta={`IVA ${Math.round(c.tasaIva * 100)} %`} valor={clp(c.iva)} />
        <div className="pt-2"><Fila etiqueta="Total" valor={clp(c.total)} fuerte /></div>
      </dl>

      <div className="ticket-corte" aria-hidden="true" />

      <dl className="grid gap-x-6 gap-y-2 px-5 py-4 text-sm sm:grid-cols-2 sm:px-6">
        <div><dt className="text-marino-suave">Entrega</dt><dd className="font-semibold">{fechaLarga(c.fechaEntrega)}, {c.ventanaEntrega}</dd></div>
        <div><dt className="text-marino-suave">Modalidad</dt><dd className="font-semibold">{FRECUENCIA[c.frecuencia]}</dd></div>
        {!compacto && (
          <>
            <div><dt className="text-marino-suave">Pago</dt><dd className="font-semibold">{c.condicionPago}</dd></div>
            <div><dt className="text-marino-suave">Precios válidos hasta</dt><dd className="font-semibold">{fechaLarga(c.validaHasta)}</dd></div>
          </>
        )}
      </dl>
    </div>
  );
}
