import type { ParadaManifiesto } from "@/lib/reparto/manifiesto";
import { ETIQUETA_MEDIO, ETIQUETA_PAGO } from "@/lib/domicilio/tipos";
import { enlaceGoogleMaps, enlaceTelefono, enlaceWaze } from "@/lib/reparto/navegacion";
import { clp, fechaLarga, telefonoChile } from "@/lib/formato";
import { Chip, ChipParada } from "./etiquetas";

/** Detalle de una parada del manifiesto: lo necesario para entregar. */
export function TarjetaParada({ pa, acciones, enlacePedido }: { pa: ParadaManifiesto; acciones?: React.ReactNode; enlacePedido?: string }) {
  const p = pa.pedido;
  return (
    <article className={`rounded-xl border bg-white p-4 ${pa.estado === "pendiente" ? "border-celeste-borde" : "border-slate-200 bg-slate-50"}`} aria-labelledby={`parada-${pa.id}`}>
      <header className="flex flex-wrap items-start justify-between gap-2">
        <h3 id={`parada-${pa.id}`} className="font-display text-xl font-bold">
          <span className="mr-2 inline-flex h-8 w-8 items-center justify-center rounded-full bg-marino font-sans text-base text-white">{pa.posicion}</span>
          {enlacePedido ? <a className="underline" href={enlacePedido}>{p.numero}</a> : p.numero}
        </h3>
        <div className="flex flex-wrap gap-1">
          <ChipParada e={pa.estado} />
          {p.lat === null && <Chip tono="rojo">Sin ubicación validada</Chip>}
        </div>
      </header>

      <p className="mt-2 text-lg font-semibold">{p.direccion}, {p.comuna}</p>
      {p.referencias && <p className="text-sm">Referencias: {p.referencias}</p>}
      {pa.estado === "pendiente" && (
        <div className="mt-2 flex flex-wrap gap-2">
          <a className="boton boton-secundario min-h-11" href={enlaceGoogleMaps(p)} target="_blank" rel="noopener noreferrer">Google Maps</a>
          <a className="boton boton-secundario min-h-11" href={enlaceWaze(p)} target="_blank" rel="noopener noreferrer">Waze</a>
          <a className="boton boton-secundario min-h-11" href={enlaceTelefono(p.destinatario.telefono)}>Llamar a quien recibe</a>
        </div>
      )}

      <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
        <div><dt className="font-semibold">Recibe</dt><dd>{p.destinatario.nombre} · {telefonoChile(p.destinatario.telefono)}</dd></div>
        {!p.mismoReceptor && <div><dt className="font-semibold">Solicitó</dt><dd>{p.solicitante.nombre} · <a className="underline" href={enlaceTelefono(p.solicitante.telefono)}>{telefonoChile(p.solicitante.telefono)}</a></dd></div>}
        <div>
          <dt className="font-semibold">Productos</dt>
          <dd>{pa.lineas.map((l) => (
            <span key={l.sku} className="block">{l.cantidad} × {l.nombre}{l.retornable && ` · retirar ${l.envasesARetirar} envases`}</span>
          ))}</dd>
        </div>
        <div>
          <dt className="font-semibold">Pago</dt>
          <dd>{p.montoPendiente > 0
            ? <><strong>Por cobrar {clp(p.montoPendiente)}</strong> · {ETIQUETA_MEDIO[p.medioPago]} · {ETIQUETA_PAGO[p.pagoEstado]}</>
            : "Pagado"}</dd>
        </div>
      </dl>
      {p.instrucciones && <p className="mt-2 rounded-lg bg-celeste px-3 py-2 text-sm"><strong>Instrucciones:</strong> {p.instrucciones}</p>}
      {p.observaciones && <p className="mt-2 text-sm"><strong>Observaciones:</strong> {p.observaciones}</p>}
      {p.notasInternas && <p className="mt-2 rounded-lg bg-aviso px-3 py-2 text-sm text-aviso-texto"><strong>Nota interna:</strong> {p.notasInternas}</p>}

      {pa.cierre && (
        <p className="mt-3 rounded-lg bg-slate-100 px-3 py-2 text-sm">
          <strong>{pa.cierre.resultado.replaceAll("_", " ")}</strong>
          {pa.cierre.receptor && ` · recibió ${pa.cierre.receptor}`}
          {pa.cierre.motivo && ` · ${pa.cierre.motivo}`}
          {pa.cierre.nuevaFecha && ` · nueva fecha ${fechaLarga(pa.cierre.nuevaFecha)}`}
          {pa.cierre.pagoDeclarado ? ` · cobró ${clp(pa.cierre.pagoDeclarado)}` : ""}
          {pa.cierre.observaciones && ` · ${pa.cierre.observaciones}`}
        </p>
      )}
      {acciones && <div className="mt-3">{acciones}</div>}
    </article>
  );
}
