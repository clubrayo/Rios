import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { paginaPropietario } from "@/lib/auth/servidor";
import { UUID } from "@/lib/portal/api";
import { cargarCatalogo, ErrorDatos, eventosCotizacion, obtenerCotizacion, obtenerDestinatario, revisionesDeFolio } from "@/lib/portal/repo";
import { estadoBorrador, nombreArchivo } from "@/lib/portal/servicio-cotizacion";
import { nombreDestinatario } from "@/lib/cotizacion-formal/faltantes";
import { proveedorCorreoConfigurado } from "@/lib/correo/proveedor";
import { clp, fechaConAnio, fechaLarga } from "@/lib/formato";
import { EditorBorrador } from "@/components/portal/EditorBorrador";
import { AccionesEmitida } from "@/components/portal/AccionesEmitida";
import { Estado, fechaHora } from "@/components/portal/ui";
import { pedidoDeCotizacion } from "@/lib/domicilio/gestion";
import { ProgramarPedidoEmpresa } from "@/components/operacion/ProgramarPedidoEmpresa";

export const metadata: Metadata = { title: "Cotización" };

const EVENTOS: Record<string, string> = {
  creada: "Borrador creado",
  editada: "Borrador editado",
  emitida: "Emitida",
  estado_cambiado: "Cambio de estado",
  revision_creada: "Se creó una revisión",
  pdf_previsualizado: "PDF visto",
  pdf_descargado: "PDF descargado",
  pdf_compartido: "PDF compartido desde el dispositivo (sin confirmar recepción)",
  whatsapp_abierto: "Chat de WhatsApp abierto (sin confirmar envío)",
  correo_enviado: "Correo enviado por el proveedor",
  correo_fallido: "Falló el envío por correo",
  envio_confirmado: "Envío confirmado",
  pedido_creado: "Pedido de reparto creado",
  pedido_pendiente: "Aceptada: pedido por programar",
};

function detalleEvento(tipo: string, d: Record<string, unknown>): string {
  if (tipo === "estado_cambiado") return `${d.de} → ${d.a}`;
  if (tipo === "envio_confirmado") return [`canal: ${d.canal}`, d.nota ? String(d.nota) : null, d.para ? `a ${d.para}` : null].filter(Boolean).join(" · ");
  if (tipo === "correo_enviado" || tipo === "correo_fallido") return [d.para && `a ${d.para}`, d.error && String(d.error)].filter(Boolean).join(" · ");
  if (tipo === "emitida") return `folio ${d.folio}${Number(d.revision) > 1 ? ` rev. ${d.revision}` : ""}`;
  if (tipo === "revision_creada") return `revisión ${d.nueva_revision}`;
  if (tipo === "pedido_creado") return `${d.pedido} para el ${d.fecha}`;
  if (tipo === "pedido_pendiente") return String(d.motivo ?? "");
  return "";
}

export default async function Cotizacion({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const a = await paginaPropietario(`/portal/cotizaciones/${id}`);
  if ("noConfigurado" in a) return null;
  if (!UUID.test(id)) notFound();
  const sb = a.supabase;
  const cot = await obtenerCotizacion(sb, id).catch((e) => {
    if (e instanceof ErrorDatos && e.estado === 404) notFound();
    throw e;
  });
  const [dest, eventos, revisiones, pedido] = await Promise.all([
    obtenerDestinatario(sb, cot.empresa_id),
    eventosCotizacion(sb, id),
    cot.folio ? revisionesDeFolio(sb, cot.folio) : Promise.resolve([]),
    cot.estado === "aceptada" ? pedidoDeCotizacion(sb, id) : Promise.resolve(null),
  ]);
  const motivoPendiente = eventos.find((e) => e.tipo === "pedido_pendiente")?.detalle?.motivo;
  const titulo = cot.folio ? `${cot.folio}${cot.revision > 1 ? ` rev. ${cot.revision}` : ""}` : "Nueva cotización";

  let cuerpo: React.ReactNode;
  if (cot.estado === "borrador") {
    const [{ calculo, faltantes }, cat] = await Promise.all([estadoBorrador(sb, cot), cargarCatalogo(sb, false)]);
    cuerpo = (
      <EditorBorrador
        id={cot.id}
        inicial={cot.borrador}
        productos={cat.productos.map((p) => ({ id: p.id, nombre: p.presentacion && !p.nombre.includes(p.presentacion) ? `${p.nombre} (${p.presentacion})` : p.nombre, precioNeto: p.precioNeto, esPrecioDemo: p.esPrecioDemo, activo: p.activo, ventaEmpresas: p.ventaEmpresas }))}
        comunas={cat.coberturas.filter((c) => c.activa).map((c) => c.comuna).sort((x, y) => x.localeCompare(y, "es"))}
        calculoInicial={calculo}
        faltantesIniciales={faltantes}
      />
    );
  } else {
    const s = cot.snapshot!;
    const ultima = revisiones.length === 0 || revisiones[revisiones.length - 1]!.id === cot.id;
    const hayBorrador = revisiones.some((r) => r.estado === "borrador");
    cuerpo = (
      <div className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_26rem]">
        <section className="self-start rounded-xl border border-celeste-borde bg-white p-5" aria-labelledby="detalle">
          <h2 id="detalle" className="text-xl font-bold">Detalle emitido</h2>
          <p className="text-sm text-marino-suave">Copia guardada al emitir. No cambia aunque cambien el catálogo o los datos del cliente.</p>
          <table className="mt-4 w-full text-sm">
            <thead className="text-left text-marino-suave"><tr><th className="pb-2">Producto</th><th className="pb-2 pl-3 text-right">Cant.</th><th className="hidden pb-2 pl-3 text-right sm:table-cell">Unit. neto</th><th className="pb-2 pl-3 text-right whitespace-nowrap">Total neto</th></tr></thead>
            <tbody className="divide-y divide-celeste-borde">
              {s.lineas.map((l) => (
                <tr key={l.sku} className="align-top"><td className="py-1.5">{l.nombre}{l.descuentoPorcentaje > 0 && <span className="text-hoja"> (−{l.descuentoPorcentaje} %)</span>}<span className="block text-xs text-marino-suave sm:hidden">{clp(l.precioUnitarioNeto)} neto c/u</span></td><td className="py-1.5 pl-3 text-right tabular-nums">{l.cantidad}</td><td className="hidden py-1.5 pl-3 text-right tabular-nums sm:table-cell">{clp(l.precioUnitarioNeto)}</td><td className="py-1.5 pl-3 text-right tabular-nums whitespace-nowrap">{clp(l.totalLineaNeto)}</td></tr>
              ))}
            </tbody>
          </table>
          <dl className="mt-4 ml-auto max-w-xs space-y-1 text-sm">
            <div className="flex justify-between"><dt>Neto</dt><dd className="tabular-nums">{clp(s.totales.netoAfecto)}</dd></div>
            <div className="flex justify-between"><dt>IVA</dt><dd className="tabular-nums">{clp(s.totales.iva)}</dd></div>
            <div className="flex justify-between border-t border-celeste-borde pt-1 text-lg font-bold"><dt>Total</dt><dd className="tabular-nums">{clp(s.totales.total)}</dd></div>
          </dl>
          <dl className="mt-4 grid gap-2 text-sm sm:grid-cols-2">
            <div><dt className="text-marino-suave">Emitida</dt><dd>{fechaConAnio(s.condiciones.fechaEmision)}{cot.emitida_en && ` (${fechaHora(cot.emitida_en)})`}</dd></div>
            <div><dt className="text-marino-suave">Válida hasta</dt><dd>{fechaConAnio(s.condiciones.validaHasta)}</dd></div>
            <div><dt className="text-marino-suave">Pago</dt><dd>{s.condiciones.condicionPago}</dd></div>
            <div><dt className="text-marino-suave">Despacho</dt><dd>{[s.entrega.direccion, s.entrega.comuna].filter(Boolean).join(", ")}</dd></div>
            {cot.enviada_en && <div><dt className="text-marino-suave">Envío confirmado</dt><dd>{fechaHora(cot.enviada_en)}</dd></div>}
          </dl>
        </section>
        <AccionesEmitida
          id={cot.id}
          folio={cot.folio!}
          revision={cot.revision}
          estado={cot.estado}
          total={s.totales.total}
          destinatario={{ nombre: dest.nombre_contacto ?? nombreDestinatario(dest), correo: dest.correo, telefono: dest.telefono }}
          correoConfigurado={proveedorCorreoConfigurado() !== null}
          puedeCorregir={ultima && !hayBorrador && ["emitida", "enviada", "vencida", "rechazada"].includes(cot.estado)}
          nombreArchivo={nombreArchivo(cot)}
        />
      </div>
    );
  }

  return (
    <>
      <div className="mb-6">
        <p className="text-sm"><Link href={`/portal/clientes/${dest.id}`} className="text-agua hover:underline">{nombreDestinatario(dest)}</Link></p>
        <div className="mt-1 flex flex-wrap items-center gap-3">
          <h1 className="text-3xl font-bold sm:text-4xl">{titulo}</h1>
          <Estado estado={cot.estado} />
        </div>
        {cot.estado === "borrador" && cot.revision > 1 && <p className="mt-1 text-sm text-marino-suave">Revisión {cot.revision} en preparación. La revisión anterior sigue vigente hasta que emitas esta.</p>}
      </div>
      {cot.estado === "aceptada" && cot.snapshot && (
        <section className="mb-8 rounded-xl border border-celeste-borde bg-white p-5" aria-labelledby="pedido-empresa">
          <h2 id="pedido-empresa" className="text-xl font-bold">Pedido de reparto</h2>
          {pedido ? (
            <p className="mt-2 text-sm">Pedido <Link href={`/portal/pedidos/${pedido.id}`} className="font-semibold text-agua underline">{pedido.numero}</Link> programado para el {fechaLarga(pedido.fecha_programada)}. Se gestiona en Pedidos (cambio de fecha, rutas y entrega).</p>
          ) : (
            <>
              <p className="mt-2 text-sm text-aviso-texto">Por programar{motivoPendiente ? `: ${String(motivoPendiente)}` : "."} Indica la fecha (y lo que falte) para crear el pedido.</p>
              <ProgramarPedidoEmpresa
                cotizacionId={cot.id}
                fechaSugerida={cot.snapshot.entrega.fechaIndicada ? cot.snapshot.entrega.fechaEntrega : null}
                direccion={cot.snapshot.entrega.direccion ?? cot.snapshot.destinatario.direccion}
                telefono={cot.snapshot.destinatario.telefono}
              />
            </>
          )}
        </section>
      )}
      {cuerpo}

      <div className="mt-10 grid gap-8 lg:grid-cols-2">
        {revisiones.length > 1 && (
          <section aria-labelledby="revs">
            <h2 id="revs" className="mb-3 text-xl font-bold">Revisiones de {cot.folio}</h2>
            <ul className="divide-y divide-celeste-borde rounded-xl border border-celeste-borde bg-white">
              {revisiones.map((r) => (
                <li key={r.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                  <Link href={`/portal/cotizaciones/${r.id}`} className={`font-semibold ${r.id === cot.id ? "" : "text-agua hover:underline"}`}>Revisión {r.revision}{r.id === cot.id && " (esta)"}</Link>
                  <span className="flex items-center gap-3"><span className="tabular-nums">{r.total !== null ? clp(r.total) : "—"}</span><Estado estado={r.estado} /></span>
                </li>
              ))}
            </ul>
          </section>
        )}
        <section aria-labelledby="hist">
          <h2 id="hist" className="mb-3 text-xl font-bold">Historial</h2>
          <ol className="divide-y divide-celeste-borde rounded-xl border border-celeste-borde bg-white text-sm">
            {eventos.map((e) => (
              <li key={e.id} className="px-4 py-2.5">
                <span className="font-semibold">{EVENTOS[e.tipo] ?? e.tipo}</span>
                {detalleEvento(e.tipo, e.detalle) && <span className="text-marino-suave"> · {detalleEvento(e.tipo, e.detalle)}</span>}
                <span className="block text-xs text-marino-suave">{fechaHora(e.creado_en)}{e.actor === a.usuario.id ? " · Mauricio" : ""}</span>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </>
  );
}
