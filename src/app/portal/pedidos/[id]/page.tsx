import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { paginaPropietario } from "@/lib/auth/servidor";
import { obtenerDetallePedido } from "@/lib/domicilio/gestion";
import { ErrorDatos } from "@/lib/portal/repo";
import { UUID } from "@/lib/portal/api";
import { configMapas } from "@/lib/reparto/mapas/ors";
import { montoPendiente } from "@/lib/reparto/manifiesto";
import { enlaceGoogleMaps } from "@/lib/reparto/navegacion";
import { ETIQUETA_MEDIO } from "@/lib/domicilio/tipos";
import { clp, fechaLarga, telefonoChile } from "@/lib/formato";
import { fechaCorta, fechaHora } from "@/components/portal/ui";
import { comisionDePedido } from "@/lib/ventas/repo";
import { textoAtribuidaA, textoEventoCreado, textoIngresadoPor } from "@/lib/ventas/atribucion";
import { ETIQUETA_BASE, ETIQUETA_COMISION, ETIQUETA_MOVIMIENTO, fechaLocal } from "@/lib/ventas/periodos";
import { Chip, ChipConfirmacion, ChipEstado, ChipPago } from "@/components/operacion/etiquetas";
import { AccionesPedido, RevertirCierre, RevisarComprobante } from "@/components/operacion/AccionesPedido";

export const metadata: Metadata = { title: "Pedido" };

const EVENTO: Record<string, string> = {
  creado: "Pedido recibido", comprobante_subido: "Comprobante subido por el cliente", comprobante_aprobado: "Comprobante aprobado",
  comprobante_rechazado: "Comprobante rechazado", confirmado_telefono: "Confirmado por teléfono", pago_registrado: "Pago registrado",
  ubicacion_actualizada: "Ubicación actualizada", asignado_ruta: "Asignado a ruta", retirado_ruta: "Retirado de ruta", movido_ruta: "Movido a otra ruta",
  CAMBIO_DE_FECHA: "Cambio de fecha", NO_ENTREGADO: "No entregado", ENTREGADO: "Entregado", ANULADO: "Anulado", cierre_revertido: "Cierre corregido", nota: "Nota",
};
const ACTOR: Record<string, string> = { cliente: "cliente", propietario: "Mauricio", operador: "operador", repartidor: "repartidor", vendedor: "vendedor", sistema: "sistema" };

function detalleEvento(d: Record<string, unknown>): string {
  const partes: string[] = [];
  if (d.motivo) partes.push(String(d.motivo));
  if (d.nota) partes.push(String(d.nota));
  if (d.de && d.a) partes.push(`${d.de} → ${d.a}`);
  if (d.receptor) partes.push(`recibió ${d.receptor}`);
  if (d.monto) partes.push(clp(Number(d.monto)));
  if (d.ruta && typeof d.ruta === "string" && d.ruta.startsWith("R-")) partes.push(`ruta ${d.ruta}`);
  if (d.origen === "automatico" || d.origen === "manual") partes.push(d.origen === "automatico" ? "proceso automático" : "manual");
  else if (d.origen === "empresa") partes.push("pedido de empresa");
  if (d.aviso) partes.push(String(d.aviso));
  if (d.avisoCapacidad) partes.push(`Atención: ${d.avisoCapacidad}`);
  if (d.resultadoAnterior) partes.push(`anulaba ${d.resultadoAnterior}`);
  const creado = textoEventoCreado(d);
  if (creado) partes.push(creado);
  if (d.cotizacion) partes.push(`cotización ${d.cotizacion}${Number(d.revision) > 1 ? ` rev. ${d.revision}` : ""}`);
  return partes.join(" · ");
}

export default async function DetallePedido({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const a = await paginaPropietario(`/portal/pedidos/${id}`);
  if ("noConfigurado" in a) return null;
  if (!UUID.test(id)) notFound();
  let d;
  try {
    d = await obtenerDetallePedido(a.supabase, id);
  } catch (e) {
    if (e instanceof ErrorDatos && e.estado === 404) notFound();
    throw e;
  }
  const p = d.pedido;
  const pendiente = montoPendiente(p);
  const comision = p.origen === "vendedor" ? await comisionDePedido(a.supabase, id) : null;
  const atrib = { origen: p.origen, ingresadoPor: (p.ingresado_por as string | null | undefined) ?? null, vendedor: comision?.vendedor ?? null };
  const signo = (n: number) => (n < 0 ? `−\u2060${clp(-n)}` : clp(n));
  return (
    <>
      <p className="text-sm"><Link href="/portal/pedidos" className="text-agua underline">← Pedidos</Link></p>
      <div className="mt-2 mb-6 flex flex-wrap items-center gap-3">
        <h1 className="text-3xl font-bold sm:text-4xl">{p.numero}</h1>
        <ChipEstado e={p.estado} />
        {p.estado === "SOLICITADO" && <ChipConfirmacion c={p.confirmacion} />}
        <ChipPago e={p.pago_estado} />
        {p.ruta && <Link href={`/portal/reparto/${p.ruta.id}`}><Chip tono="indigo">Ruta {p.ruta.numero}</Chip></Link>}
      </div>

      <section className="mb-6 rounded-xl border border-celeste-borde bg-white p-5">
        <AccionesPedido
          id={p.id} estado={p.estado} confirmado={p.confirmacion === "confirmado"} medioPago={p.medio_pago} pendientePago={pendiente}
          notas={p.notas_internas} geoEstado={p.geo_estado} rutaActual={p.ruta} rutasDeLaFecha={d.rutasDeLaFecha} mapasConfigurado={configMapas() !== null}
        />
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-celeste-borde bg-white p-5">
          <h2 className="text-xl font-bold">Entrega</h2>
          <dl className="mt-3 space-y-2 text-sm">
            <div><dt className="font-semibold">Fecha programada</dt><dd>{fechaLarga(p.fecha_programada)}{p.fecha_programada !== p.fecha_solicitada && ` (solicitada para el ${fechaLarga(p.fecha_solicitada)})`}</dd></div>
            <div><dt className="font-semibold">Dirección</dt><dd>{p.direccion}, {p.comuna}</dd></div>
            {p.referencias && <div><dt className="font-semibold">Referencias</dt><dd>{p.referencias}</dd></div>}
            {p.instrucciones && <div><dt className="font-semibold">Instrucciones</dt><dd>{p.instrucciones}</dd></div>}
            <div><dt className="font-semibold">Ubicación</dt><dd>
              {p.lat !== null && p.lng !== null
                ? <><a className="text-agua underline" href={enlaceGoogleMaps({ lat: Number(p.lat), lng: Number(p.lng), direccion: p.direccion, comuna: p.comuna })} target="_blank" rel="noopener noreferrer">{Number(p.lat).toFixed(5)}, {Number(p.lng).toFixed(5)}</a> · {p.geo_fuente === "cliente" ? "compartida por el cliente" : p.geo_fuente === "proveedor" ? "servicio de mapas" : "ingresada manualmente"}</>
                : <Chip tono="rojo">{p.geo_estado === "no_localizable" ? "No localizable" : "Sin ubicar"}</Chip>}
              {p.geo_detalle && <span className="block text-xs text-marino-suave">{p.geo_detalle}</span>}
            </dd></div>
          </dl>
          <h2 className="mt-6 text-xl font-bold">Personas</h2>
          <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
            <div><dt className="font-semibold">Solicita</dt><dd>{p.solicitante_nombre}<br /><a className="text-agua underline" href={`tel:${p.solicitante_telefono}`}>{telefonoChile(p.solicitante_telefono)}</a>{p.solicitante_correo && <><br />{p.solicitante_correo}</>}</dd></div>
            <div><dt className="font-semibold">Recibe</dt><dd>{p.mismo_receptor ? "La misma persona" : <>{p.destinatario_nombre}<br /><a className="text-agua underline" href={`tel:${p.destinatario_telefono}`}>{telefonoChile(p.destinatario_telefono)}</a></>}</dd></div>
          </dl>
          {p.observaciones && <p className="mt-4 rounded-lg bg-celeste p-3 text-sm"><strong>Observaciones del cliente:</strong> {p.observaciones}</p>}
          {p.notas_internas && <p className="mt-2 rounded-lg bg-aviso p-3 text-sm text-aviso-texto"><strong>Notas internas:</strong> {p.notas_internas}</p>}
        </section>

        <section className="rounded-xl border border-celeste-borde bg-white p-5">
          <h2 className="text-xl font-bold">Productos y montos</h2>
          <table className="mt-3 w-full text-sm">
            <tbody>
              {d.lineas.map((l) => (
                <tr key={l.sku}>
                  <td className="py-1">{l.cantidad} × {l.nombre}{l.retornable && <span className="block text-xs text-marino-suave">retira {l.envases_entregados} envases{l.envases_comprados ? ` · ${l.envases_comprados} envases nuevos (${clp(l.total_envases_final ?? l.total_envases_neto)})` : ""}</span>}</td>
                  <td className="py-1 text-right tabular-nums">{clp(l.total_final ?? l.total_neto)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {p.precios_con_iva && <p className="mt-1 text-xs text-marino-suave">Precios a domicilio con IVA incluido.</p>}
          <dl className="mt-3 space-y-1 border-t border-celeste-borde pt-3 text-sm">
            {(p.precios_con_iva ? p.envases_final ?? 0 : p.envases_neto) > 0 && <div className="flex justify-between"><dt>Envases nuevos</dt><dd className="tabular-nums">{clp(p.precios_con_iva ? p.envases_final ?? 0 : p.envases_neto)}</dd></div>}
            {Number(p.condiciones?.descuentoNeto ?? 0) > 0 && <div className="flex justify-between"><dt>Descuento (neto)</dt><dd className="tabular-nums">−{clp(Number(p.condiciones?.descuentoNeto))}</dd></div>}
            <div className="flex justify-between"><dt>Despacho</dt><dd className="tabular-nums">{p.despacho_neto ? clp(p.precios_con_iva ? p.despacho_final ?? p.despacho_neto : p.despacho_neto) : "Sin costo"}</dd></div>
            <div className="flex justify-between text-base font-bold"><dt>Total</dt><dd className="tabular-nums">{clp(p.total)}</dd></div>
            <div className="flex justify-between text-xs text-marino-suave"><dt>Neto · IVA</dt><dd className="tabular-nums">{clp(p.neto)} · {clp(p.iva)}</dd></div>
            <div className="flex justify-between"><dt>Pagado</dt><dd className="tabular-nums">{clp(p.monto_pagado)}</dd></div>
            <div className="flex justify-between"><dt>Medio de pago</dt><dd>{ETIQUETA_MEDIO[p.medio_pago]}</dd></div>
          </dl>
          <p className="mt-3 text-xs text-marino-suave">Recibido {fechaHora(p.creado_en)}.{p.confirmado_en && ` Confirmado ${fechaHora(p.confirmado_en)} (${p.metodo_confirmacion === "telefono" ? "teléfono" : p.metodo_confirmacion === "cotizacion" ? "cotización aceptada" : "comprobante"}).`}</p>

          <h2 className="mt-6 text-xl font-bold">Comprobantes</h2>
          {d.comprobantes.length === 0 ? <p className="mt-2 text-sm text-marino-suave">Sin comprobantes.</p> : (
            <ul className="mt-2 space-y-3 text-sm">
              {d.comprobantes.map((c) => (
                <li key={c.id} className="rounded-lg border border-celeste-borde p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <a className="font-semibold text-agua underline" href={`/api/portal/comprobantes/${c.id}/archivo`} target="_blank" rel="noopener noreferrer">{c.nombre_archivo}</a>
                    <Chip tono={c.estado === "aprobado" ? "verde" : c.estado === "rechazado" ? "rojo" : "ambar"}>{c.estado === "pendiente" ? "Por revisar" : c.estado}</Chip>
                    <span className="text-xs text-marino-suave">{fechaHora(c.subido_en)}{c.monto_declarado ? ` · declara ${clp(c.monto_declarado)}` : ""}</span>
                  </div>
                  {c.nota_revision && <p className="mt-1 text-xs">{c.nota_revision}</p>}
                  {c.estado === "pendiente" && <RevisarComprobante id={c.id} montoSugerido={c.monto_declarado ?? pendiente} />}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="mt-6 rounded-xl border border-celeste-borde bg-white p-5">
        <h2 className="text-xl font-bold">Origen y comisión</h2>
        <dl className="mt-2 grid gap-2 text-sm sm:grid-cols-2">
          <div><dt className="font-semibold">Ingresado por</dt><dd>{textoIngresadoPor(atrib)}</dd></div>
          <div><dt className="font-semibold">Venta atribuida a</dt><dd>{textoAtribuidaA(atrib)} <span className="text-marino-suave">· fija, no se cambia</span></dd></div>
        </dl>
        {comision ? (
          <div className="mt-3 text-sm">
            <p>Comisión de <strong>{clp(comision.monto)}</strong>: {(comision.tasa * 100).toLocaleString("es-CL")} % sobre {clp(comision.baseMonto)} ({ETIQUETA_BASE[comision.baseTipo] ?? comision.baseTipo}).</p>
            <p className="mt-1">Estado: <strong>{ETIQUETA_COMISION[comision.estado]}</strong>{comision.ganadaEn && ` · ganada el ${fechaCorta(fechaLocal(comision.ganadaEn))}`}{comision.anuladaEn && ` · anulada el ${fechaCorta(fechaLocal(comision.anuladaEn))}`}.</p>
            <ul className="mt-2 space-y-1 border-l-2 border-celeste-borde pl-3 text-xs">
              {comision.movimientos.map((m) => <li key={m.id}>{fechaHora(m.creadoEn)} · {ETIQUETA_MOVIMIENTO[m.tipo]} · {m.motivo}{m.efectoGanada ? ` · ${signo(m.efectoGanada)}` : ""}</li>)}
            </ul>
          </div>
        ) : (
          p.origen === "empresa" && p.cotizacion_id ? (
            <p className="mt-2 text-sm text-marino-suave">Pedido de empresa generado al aceptar la cotización <Link href={`/portal/cotizaciones/${p.cotizacion_id}`} className="font-semibold text-agua underline">{String(p.condiciones?.cotizacion ?? "")}{Number(p.condiciones?.revision ?? 1) > 1 ? ` rev. ${p.condiciones?.revision}` : ""}</Link>{p.condiciones?.condicionPago ? ` · Pago: ${String(p.condiciones.condicionPago)}` : ""}. No genera comisión.</p>
          ) : (
            <p className="mt-2 text-sm text-marino-suave">{p.origen === "propietario" ? "Venta propia" : "Pedido web"}: no genera comisión.</p>
          )
        )}
      </section>

      <section className="mt-6 rounded-xl border border-celeste-borde bg-white p-5">
        <h2 className="text-xl font-bold">Intentos de entrega</h2>
        {d.intentos.length === 0 ? <p className="mt-2 text-sm text-marino-suave">Aún no hay intentos.</p> : (
          <ul className="mt-2 space-y-2 text-sm">
            {d.intentos.map((i) => (
              <li key={i.id} className={`rounded-lg border p-3 ${i.revertido_en ? "border-dashed border-slate-300 text-slate-500" : "border-celeste-borde"}`}>
                <strong>{i.resultado.replaceAll("_", " ")}</strong> · {fechaLarga(i.fecha)} · registrado {fechaHora(i.registrado_en)}
                {i.receptor && <> · recibió {i.receptor}</>}
                {i.motivo && <> · {i.motivo}</>}
                {i.nueva_fecha && <> · reprogramado al {fechaLarga(i.nueva_fecha)}</>}
                {i.observaciones && <span className="block text-xs">{i.observaciones}</span>}
                {i.revertido_en ? <span className="block text-xs">Corregido {fechaHora(i.revertido_en)}: {i.motivo_reversion}</span> : <RevertirCierre id={i.id} />}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="mt-6 rounded-xl border border-celeste-borde bg-white p-5">
        <h2 className="text-xl font-bold">Historial</h2>
        <ol className="mt-3 space-y-2 border-l-2 border-celeste-borde pl-4 text-sm">
          {d.eventos.map((e) => (
            <li key={e.id}>
              <span className="font-semibold">{EVENTO[e.tipo] ?? e.tipo}</span>
              <span className="text-marino-suave"> · {fechaHora(e.creado_en)} · {ACTOR[e.actor_tipo] ?? e.actor_tipo}</span>
              {detalleEvento(e.detalle) && <span className="block text-xs">{detalleEvento(e.detalle)}</span>}
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}
