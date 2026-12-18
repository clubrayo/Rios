"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { CalculoPedido, DatosPaginaDomicilio, MedioPago, ResultadoCalculo } from "@/lib/domicilio/tipos";
import { ETIQUETA_MEDIO } from "@/lib/domicilio/tipos";
import { avisoFueraDeHorario, estadoAtencion, siguientePaso } from "@/lib/domicilio/horario";
import { telefonoCl } from "@/lib/domicilio/esquema";
import { clp, fechaLarga } from "@/lib/formato";
import { describirHorario, ventanaDeFecha } from "@/lib/chile/horario-semana";
import { enlaceWhatsApp } from "@/lib/enlaces";
import { enviarJson } from "@/lib/http-cliente";

type Errores = Record<string, string>;
type EstadoEnvio =
  | { tipo: "editando" }
  | { tipo: "enviando" }
  | { tipo: "sin_conexion" }
  | { tipo: "listo"; numero: string; token?: string; repetido: boolean; total: number; fecha: string; medio: MedioPago };

const nuevaClave = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : "");

function Cantidad({ valor, onCambio, etiqueta, max }: { valor: number; onCambio: (n: number) => void; etiqueta: string; max: number }) {
  return (
    <div className="flex items-center">
      <button type="button" className="h-11 w-11 rounded-l-lg border border-celeste-borde bg-white text-lg font-bold hover:bg-celeste" aria-label={`Quitar uno: ${etiqueta}`} onClick={() => onCambio(Math.max(0, valor - 1))}>−</button>
      <input
        type="number" inputMode="numeric" min={0} max={max} aria-label={`Cantidad: ${etiqueta}`}
        value={valor === 0 ? "" : valor} placeholder="0"
        onChange={(e) => onCambio(Math.max(0, Math.min(max, Math.floor(Number(e.target.value) || 0))))}
        className="h-11 w-16 border-y border-celeste-borde text-center tabular-nums [appearance:textfield] focus:outline-none focus-visible:outline-3 focus-visible:outline-agua [&::-webkit-inner-spin-button]:appearance-none"
      />
      <button type="button" className="h-11 w-11 rounded-r-lg border border-celeste-borde bg-white text-lg font-bold hover:bg-celeste" aria-label={`Agregar uno: ${etiqueta}`} onClick={() => onCambio(Math.min(max, valor + 1))}>+</button>
    </div>
  );
}

function Campo({ id, etiqueta, error, ayuda, children }: { id: string; etiqueta: string; error?: string; ayuda?: string; children: React.ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-semibold">{etiqueta}</label>
      {children}
      {ayuda && !error && <p className="mt-1 text-xs text-marino-suave">{ayuda}</p>}
      {error && <p id={`${id}-error`} className="mt-1 text-sm text-error">{error}</p>}
    </div>
  );
}

function Seccion({ n, titulo, children }: { n: number; titulo: string; children: React.ReactNode }) {
  return (
    <fieldset className="rounded-xl border border-celeste-borde bg-white p-5 sm:p-6">
      <legend className="flex items-center gap-2 px-1 font-display text-xl font-bold">
        <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-marino text-sm font-sans text-white">{n}</span>
        {titulo}
      </legend>
      <div className="mt-2 space-y-4">{children}</div>
    </fieldset>
  );
}

/**
 * Formulario de pedido a domicilio. `modo="vendedor"` es el mismo formulario usado desde el
 * portal del vendedor: mismas validaciones y cálculo, otro destino (la base atribuye el
 * pedido al vendedor de la sesión) y textos dirigidos al vendedor. `modo="propietario"` es el
 * mismo formulario desde el portal de Mauricio, con el selector obligatorio "Venta atribuida a"
 * (venta propia o un vendedor activo); la base valida el permiso y el vendedor.
 */
export function FormularioPedido({ d, modo = "publico", vendedores = [] }: {
  d: DatosPaginaDomicilio;
  modo?: "publico" | "vendedor" | "propietario";
  /** Solo modo propietario: vendedores activos con cuenta vinculada. */
  vendedores?: { id: string; nombre: string }[];
}) {
  const vendedor = modo === "vendedor";
  const propietario = modo === "propietario";
  /** Lo ingresa el equipo (vendedor o Mauricio) por un cliente. */
  const interno = modo !== "publico";
  const [atribucion, setAtribucion] = useState<string>("propietario");
  const nombreAtribucion = atribucion === "propietario" ? "Mauricio Ríos (venta propia)" : vendedores.find((v) => v.id === atribucion)?.nombre ?? "vendedor";
  const vendibles = useMemo(() => d.productos.filter((p) => p.precioFinal !== null), [d.productos]);
  const porConfirmar = d.productos.filter((p) => p.precioFinal === null);
  const comunas = d.coberturas.filter((c) => c.activa).map((c) => c.comuna).sort((a, b) => a.localeCompare(b, "es"));

  const [cant, setCant] = useState<Record<string, number>>({});
  const [envases, setEnvases] = useState<Record<string, number>>({});
  const [comuna, setComuna] = useState("");
  const [cot, setCot] = useState<ResultadoCalculo | null>(null);
  /** Se incrementa para volver a pedir el total al servidor (p. ej. si cambió un precio). */
  const [versionCalculo, setVersionCalculo] = useState(0);
  const router = useRouter();
  const [calculando, setCalculando] = useState(false);
  const [errores, setErrores] = useState<Errores>({});
  const [errorGeneral, setErrorGeneral] = useState<string | null>(null);
  const [mismo, setMismo] = useState(true);
  const [medio, setMedio] = useState<MedioPago | "">(d.mediosPago.length === 1 ? d.mediosPago[0]! : "");
  const [fecha, setFecha] = useState(d.fechas.find((f) => f.disponible)?.fecha ?? "");
  const [geo, setGeo] = useState<{ lat: number; lng: number } | null>(null);
  const [geoMsg, setGeoMsg] = useState<string | null>(null);
  const [envio, setEnvio] = useState<EstadoEnvio>({ tipo: "editando" });
  const [fueraDeHorario, setFueraDeHorario] = useState<string | null>(null);
  const clave = useRef<string>("");
  const abierto = useRef<number>(0);
  const formRef = useRef<HTMLFormElement>(null);
  const confirmacionRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    clave.current = nuevaClave();
    abierto.current = Date.now();
  }, []);

  // Aviso fuera del horario de atención (L-V 08:30-17:30, sin feriados). Se calcula en el navegador con la hora actual.
  useEffect(() => {
    const e = estadoAtencion(d.atencion, new Date(), d.zonaHoraria, d.feriados);
    setFueraDeHorario(e.configurado && !e.abierto ? avisoFueraDeHorario(e, d.atencion) : null);
  }, [d.atencion, d.zonaHoraria, d.feriados]);

  const bidonesPedidos = vendibles.filter((p) => p.categoria === "bidon").reduce((a, p) => a + (cant[p.id] ?? 0), 0);

  const lineas = useMemo(
    () => vendibles.filter((p) => (cant[p.id] ?? 0) > 0).map((p) => ({
      productoId: p.id,
      cantidad: cant[p.id]!,
      ...(p.retornable ? { envasesEntregados: Math.min(envases[p.id] ?? cant[p.id]!, cant[p.id]!) } : {}),
    })),
    [cant, envases, vendibles],
  );

  // Total calculado por el servidor (precios del catálogo, despacho e IVA). Se actualiza al cambiar el pedido.
  useEffect(() => {
    if (!lineas.length || !comuna) {
      setCot(null);
      return;
    }
    let vigente = true;
    setCalculando(true);
    const t = setTimeout(async () => {
      const r = await enviarJson<ResultadoCalculo & { errores?: string[] }>("/api/domicilio/cotizar", "POST", { comuna, lineas });
      if (!vigente) return;
      setCalculando(false);
      if (r.estado === 0) setCot({ ok: false, errores: ["No pudimos calcular el total. Revisa tu conexión."] });
      else setCot(r.datos.ok ? (r.datos as CalculoPedido) : { ok: false, errores: r.datos.errores ?? [r.datos.error ?? "No pudimos calcular el total."] });
    }, 350);
    return () => {
      vigente = false;
      clearTimeout(t);
    };
  }, [lineas, comuna, versionCalculo]);

  useEffect(() => {
    if (envio.tipo === "listo") confirmacionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [envio.tipo]);

  function usarUbicacion() {
    if (!("geolocation" in navigator)) {
      setGeoMsg("Tu navegador no permite compartir la ubicación.");
      return;
    }
    setGeoMsg("Obteniendo ubicación…");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude: lat, longitude: lng, accuracy } = pos.coords;
        if (lat < -34.4 || lat > -32.8 || lng < -71.8 || lng > -69.7) {
          setGeo(null);
          setGeoMsg("La ubicación queda fuera de la Región Metropolitana; no la usaremos.");
          return;
        }
        setGeo({ lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) });
        setGeoMsg(`Ubicación agregada (precisión aprox. ${Math.round(accuracy)} m).`);
      },
      () => setGeoMsg("No pudimos obtener la ubicación. Puedes enviar el pedido igual: la ubicaremos con la dirección."),
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 60_000 },
    );
  }

  function resumenWhatsApp(f: FormData) {
    const items = lineas.map((l) => `• ${l.cantidad} × ${vendibles.find((p) => p.id === l.productoId)?.nombre}`).join("\n");
    return `Hola, quiero pedir a domicilio:\n${items}\nComuna: ${comuna}\nDirección: ${f.get("direccion") ?? ""}\nFecha: ${fecha ? fechaLarga(fecha) : ""}\nNombre: ${f.get("solicitanteNombre") ?? ""}`;
  }

  async function enviar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (envio.tipo === "enviando") return;
    const f = new FormData(e.currentTarget);
    const err: Errores = {};
    if (!lineas.length) err.lineas = "Agrega al menos un producto.";
    if (!comuna) err.comuna = "Elige la comuna.";
    if (String(f.get("direccion") ?? "").trim().length < 5) err.direccion = "Escribe la dirección completa (calle, número, depto.).";
    if (!fecha) err.fechaEntrega = "Elige una fecha de entrega.";
    if (String(f.get("solicitanteNombre") ?? "").trim().length < 2) err.solicitanteNombre = "Escribe tu nombre.";
    if (!telefonoCl(String(f.get("solicitanteTelefono") ?? ""))) err.solicitanteTelefono = "Escribe un teléfono chileno, por ejemplo +56 9 1234 5678.";
    if (!mismo) {
      if (String(f.get("destinatarioNombre") ?? "").trim().length < 2) err.destinatarioNombre = "Escribe el nombre de quien recibe.";
      if (!telefonoCl(String(f.get("destinatarioTelefono") ?? ""))) err.destinatarioTelefono = "Escribe un teléfono de contacto válido.";
    }
    if (!medio) err.medioPago = "Elige cómo vas a pagar.";
    if (!f.get("aceptaContacto")) err.aceptaContacto = interno ? "Confirma que el cliente aceptó que lo llamemos para confirmar." : "Necesitamos poder llamarte para confirmar el pedido.";
    setErrores(err);
    setErrorGeneral(null);
    if (Object.keys(err).length) {
      const primero = Object.keys(err)[0]!;
      formRef.current?.querySelector<HTMLElement>(`[name="${primero}"], #${primero}`)?.focus();
      return;
    }
    if (calculando) {
      // El total en pantalla aún no corresponde al pedido actual: se confirma solo sobre un total vigente.
      setErrorGeneral("Estamos actualizando el total. Revísalo y vuelve a confirmar.");
      return;
    }
    if (cot && !cot.ok) {
      setErrorGeneral(cot.errores.join(" "));
      return;
    }
    if (!d.recibePedidos) return;
    if (!clave.current) clave.current = nuevaClave();
    setEnvio({ tipo: "enviando" });
    const cuerpo = {
      idempotencyKey: clave.current,
      solicitanteNombre: f.get("solicitanteNombre"),
      solicitanteTelefono: f.get("solicitanteTelefono"),
      solicitanteCorreo: f.get("solicitanteCorreo") || undefined,
      mismoReceptor: mismo,
      destinatarioNombre: mismo ? undefined : f.get("destinatarioNombre"),
      destinatarioTelefono: mismo ? undefined : f.get("destinatarioTelefono"),
      direccion: f.get("direccion"),
      comuna,
      referencias: f.get("referencias") || undefined,
      instrucciones: f.get("instrucciones") || undefined,
      ...(geo ?? {}),
      fechaEntrega: fecha,
      medioPago: medio,
      lineas,
      observaciones: f.get("observaciones") || undefined,
      aceptaContacto: true,
      sitioWeb: f.get("sitioWeb") || undefined,
      abiertoMs: Date.now() - abierto.current,
      // El total que la persona vio; si el precio vigente es otro, el servidor pide revisar en vez de cobrar otro monto.
      ...(cot && cot.ok ? { totalMostrado: cot.total } : {}),
      ...(propietario ? { ventaAtribuidaA: atribucion } : {}),
    };
    const r = await enviarJson<{ numero: string; token?: string; repetido: boolean; total: number; fechaProgramada: string; medioPago: MedioPago; errores?: { campo: string; mensaje: string }[] }>(vendedor ? "/api/ventas/pedidos" : propietario ? "/api/portal/pedidos" : "/api/domicilio/pedidos", "POST", cuerpo);
    if (r.estado === 0 || r.estado >= 500 && r.estado !== 503) {
      // No sabemos si llegó: se puede reintentar con la misma clave sin duplicar el pedido.
      setEnvio({ tipo: "sin_conexion" });
      return;
    }
    if (!r.datos.ok) {
      setEnvio({ tipo: "editando" });
      // Si cambió un precio o la disponibilidad, se recargan el catálogo y el total para revisarlos antes de reenviar.
      router.refresh();
      setVersionCalculo((v) => v + 1);
      const porCampo: Errores = {};
      for (const x of r.datos.errores ?? []) porCampo[x.campo] = x.mensaje;
      setErrores(porCampo);
      setErrorGeneral(r.datos.error ?? (porCampo.solicitud || (Object.keys(porCampo).length ? "Revisa los datos marcados." : "No pudimos registrar el pedido.")));
      return;
    }
    setEnvio({ tipo: "listo", numero: r.datos.numero, token: r.datos.token, repetido: r.datos.repetido, total: r.datos.total, fecha: r.datos.fechaProgramada, medio: r.datos.medioPago });
  }

  if (envio.tipo === "listo") {
    const paso = siguientePaso({ numero: envio.numero, medioPago: envio.medio, atencion: d.atencion, ahora: new Date(), zona: d.zonaHoraria, feriados: d.feriados, hayDatosTransferencia: d.hayDatosTransferencia });
    const enlace = envio.token ? `/pedido/seguimiento#n=${encodeURIComponent(envio.numero)}&t=${envio.token}` : null;
    if (interno) {
      const enlaceCompleto = enlace && typeof window !== "undefined" ? `${window.location.origin}${enlace}` : enlace;
      const e = estadoAtencion(d.atencion, new Date(), d.zonaHoraria, d.feriados);
      return (
        <div ref={confirmacionRef} className="ticket mx-auto max-w-2xl scroll-mt-6" role="status">
          <div className="p-6 sm:p-8">
            <p className="text-sm font-semibold uppercase tracking-wide text-hoja">{envio.repetido ? "Este pedido ya estaba registrado" : propietario ? `Pedido ingresado · venta atribuida a ${nombreAtribucion}` : "Pedido ingresado a tu nombre"}</p>
            <p className="mt-1 font-display text-4xl font-bold">{envio.numero}</p>
            <p className="mt-2 text-marino-suave">Total {clp(envio.total)} (IVA incluido) · entrega solicitada para el {fechaLarga(envio.fecha)} · {ETIQUETA_MEDIO[envio.medio]}</p>
          </div>
          <div className="ticket-corte" aria-hidden="true" />
          <div className="space-y-3 p-6 text-sm sm:p-8">
            <p>El pedido quedó <strong>SOLICITADO y pendiente de confirmación</strong>. {propietario
              ? <>Confírmalo con el cliente antes de agendarlo en un reparto. {atribucion === "propietario" ? "Es una venta propia: no genera comisión." : <>La comisión del vendedor queda <strong>estimada</strong> y se gana cuando el pedido se entrega y se paga completo.</>}</>
              : <>Mauricio lo confirmará por teléfono con el cliente antes de agendarlo en un reparto. La comisión queda <strong>estimada</strong> y se gana cuando el pedido se entrega y se paga completo.</>}</p>
            {e.configurado && !e.abierto && <p className="rounded-lg bg-aviso p-3 text-aviso-texto">{avisoFueraDeHorario(e, d.atencion)}</p>}
            {enlaceCompleto ? (
              <div className="rounded-lg bg-celeste p-4">
                <p className="font-semibold">Enlace de seguimiento para el cliente{envio.medio === "transferencia" ? " (ahí también puede adjuntar el comprobante)" : ""}:</p>
                <input readOnly value={enlaceCompleto} className="campo mt-2 text-xs" onFocus={(ev) => ev.currentTarget.select()} aria-label="Enlace de seguimiento" />
                <a className="mt-2 inline-flex boton boton-whatsapp" href={enlaceWhatsApp("", `Hola, tu pedido ${envio.numero} de Ríos de Manantiales quedó registrado. Puedes revisarlo aquí: ${enlaceCompleto}`)} target="_blank" rel="noopener noreferrer">Enviar por WhatsApp</a>
                <p className="mt-2 text-marino-suave">Es personal: compártelo solo con el cliente.</p>
              </div>
            ) : (
              <p className="text-marino-suave">Este pedido ya estaba registrado; el enlace de seguimiento se entregó la primera vez.</p>
            )}
            <div className="flex flex-wrap gap-2 pt-2">
              <a href={propietario ? "/portal/pedidos/nuevo" : "/ventas/nuevo"} className="boton boton-primario">Ingresar otro pedido</a>
              <a href={propietario ? "/portal/pedidos" : "/ventas"} className="boton boton-secundario">{propietario ? "Ver pedidos" : "Ver mi tablero"}</a>
            </div>
          </div>
        </div>
      );
    }
    return (
      <div ref={confirmacionRef} className="ticket mx-auto max-w-2xl scroll-mt-6" role="status">
        <div className="p-6 sm:p-8">
          <p className="text-sm font-semibold uppercase tracking-wide text-hoja">{envio.repetido ? "Este pedido ya estaba registrado" : paso.titulo}</p>
          <p className="mt-1 font-display text-4xl font-bold">{envio.numero}</p>
          <p className="mt-2 text-marino-suave">Total {clp(envio.total)} (IVA incluido) · entrega solicitada para el {fechaLarga(envio.fecha)} · {ETIQUETA_MEDIO[envio.medio]}</p>
        </div>
        <div className="ticket-corte" aria-hidden="true" />
        <div className="p-6 sm:p-8">
          <h2 className="font-display text-2xl font-bold">Qué sigue</h2>
          <ol className="mt-3 list-decimal space-y-2 pl-5">{paso.pasos.map((p) => <li key={p}>{p}</li>)}</ol>
          {enlace ? (
            <div className="mt-6 rounded-lg bg-celeste p-4 text-sm">
              <p className="font-semibold">Guarda este enlace para ver tu pedido{envio.medio === "transferencia" ? " y adjuntar el comprobante" : ""}:</p>
              <a className="mt-2 inline-flex boton boton-primario" href={enlace}>Ver mi pedido</a>
              <p className="mt-2 text-marino-suave">Es personal: quien tenga el enlace puede ver el estado del pedido. No lo publiques.</p>
            </div>
          ) : (
            <p className="mt-6 text-sm text-marino-suave">Ya habíamos recibido este pedido desde este formulario. Si necesitas el enlace de seguimiento, escríbenos por WhatsApp indicando el número.</p>
          )}
          <a className="mt-4 inline-flex boton boton-whatsapp" href={enlaceWhatsApp(d.whatsapp, `Hola, hice el pedido ${envio.numero}.`)} target="_blank" rel="noopener noreferrer">Escribir por WhatsApp</a>
        </div>
      </div>
    );
  }

  const fechaSel = d.fechas.find((f) => f.fecha === fecha);
  const ventanaSel = fecha ? ventanaDeFecha(d.horarioReparto, fecha) : null;
  const horarioTexto = describirHorario(d.horarioReparto);

  return (
    <form ref={formRef} onSubmit={enviar} noValidate className="grid gap-8 lg:grid-cols-[1fr_22rem]">
      <div className="space-y-6">
        {/* Campo trampa: invisible para personas, los programas automáticos lo completan. */}
        <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
          <label>Sitio web <input name="sitioWeb" tabIndex={-1} autoComplete="off" defaultValue="" /></label>
        </div>

        {propietario && (
          <section className="rounded-xl border border-celeste-borde bg-white p-5" aria-labelledby="titulo-atribucion">
            <label htmlFor="ventaAtribuidaA" id="titulo-atribucion" className="font-display text-xl font-bold">Venta atribuida a</label>
            <select id="ventaAtribuidaA" name="ventaAtribuidaA" required value={atribucion} onChange={(e) => setAtribucion(e.target.value)} className="campo mt-2"
              aria-describedby="ayuda-atribucion" aria-invalid={errores.ventaAtribuidaA ? true : undefined}>
              <option value="propietario">Mauricio Ríos — venta propia (sin comisión)</option>
              {vendedores.map((v) => <option key={v.id} value={v.id}>{v.nombre} — vendedor (genera comisión)</option>)}
            </select>
            <p id="ayuda-atribucion" className="mt-2 text-sm text-marino-suave">
              Es independiente del cliente y de quien recibe. El pedido queda registrado como ingresado por ti; si eliges un vendedor, aparece en su tablero y su comisión se calcula con las reglas vigentes. No se puede cambiar después.
            </p>
            {errores.ventaAtribuidaA && <p className="mt-1 text-sm text-error">{errores.ventaAtribuidaA}</p>}
          </section>
        )}

        <Seccion n={1} titulo="Productos">
          {vendibles.length === 0 && <p className="text-marino-suave">Aún no hay productos con precio vigente para pedir en línea.</p>}
          <ul className="divide-y divide-celeste-borde" id="lineas" tabIndex={-1}>
            {vendibles.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="font-semibold">{p.nombre}</p>
                  <p className="text-sm text-marino-suave">
                    {p.retornable ? "Recarga " : ""}{clp(p.precioFinal!)} c/u, IVA incluido
                    {p.retornable && p.precioEnvaseFinal !== null && <span className="block">Sin envase para cambiar: {clp(p.precioFinal! + p.precioEnvaseFinal)} (con envase nuevo)</span>}
                  </p>
                </div>
                <Cantidad valor={cant[p.id] ?? 0} etiqueta={p.nombre} max={Math.min(1000, d.config.maxUnidadesPorPedido)}
                  onCambio={(n) => setCant((c) => ({ ...c, [p.id]: n }))} />
                {p.retornable && (cant[p.id] ?? 0) > 0 && (
                  <div className="w-full rounded-lg bg-celeste px-3 py-2 text-sm">
                    <label className="flex flex-wrap items-center gap-2">
                      Envases vacíos que tienes para cambiar:
                      <input type="number" min={0} max={cant[p.id]} className="campo h-9 min-h-0 w-20 py-1"
                        value={Math.min(envases[p.id] ?? cant[p.id]!, cant[p.id]!)}
                        onChange={(e) => setEnvases((x) => ({ ...x, [p.id]: Math.max(0, Math.min(cant[p.id]!, Math.floor(Number(e.target.value) || 0))) }))} />
                    </label>
                    <p className="mt-1 text-marino-suave">
                      {p.precioEnvaseFinal !== null
                        ? `El bidón es retornable: entregas un envase vacío por cada bidón. Por cada uno que no tengas se suma un envase nuevo (+${clp(p.precioEnvaseFinal)}).`
                        : "El bidón es retornable: entrega un envase vacío por cada bidón."}
                    </p>
                  </div>
                )}
              </li>
            ))}
          </ul>
          {d.config.unidadesMinimas > 0 && (
            <p className={`text-sm ${bidonesPedidos > 0 && bidonesPedidos < d.config.unidadesMinimas ? "font-semibold text-aviso-texto" : "text-marino-suave"}`}>
              Pedido mínimo: {d.config.unidadesMinimas} bidones (de cualquier formato){bidonesPedidos > 0 ? ` · llevas ${bidonesPedidos}` : ""}.
            </p>
          )}
          {errores.lineas && <p className="text-sm text-error">{errores.lineas}</p>}
          {porConfirmar.length > 0 && (
            <p className="text-sm text-marino-suave">
              {porConfirmar.map((p) => p.nombre).join(", ")}: precio por confirmar.{" "}
              <a className="font-semibold text-agua underline" href={enlaceWhatsApp(d.whatsapp, "Hola, quiero consultar por dispensadores.")} target="_blank" rel="noopener noreferrer">Consúltanos</a>.
            </p>
          )}
        </Seccion>

        <Seccion n={2} titulo="Entrega">
          <div className="grid gap-4 sm:grid-cols-2">
            <Campo id="comuna" etiqueta="Comuna" error={errores.comuna} ayuda="Solo aparecen las comunas con reparto. ¿No está la tuya? Escríbenos por WhatsApp.">
              <select id="comuna" name="comuna" className="campo" value={comuna} onChange={(e) => setComuna(e.target.value)} aria-invalid={!!errores.comuna}>
                <option value="">Elige tu comuna</option>
                {comunas.map((c) => <option key={c}>{c}</option>)}
              </select>
            </Campo>
            <Campo id="fechaEntrega" etiqueta="Fecha de entrega" error={errores.fechaEntrega} ayuda={ventanaSel ? `Ese día entregamos entre ${ventanaSel.inicio} y ${ventanaSel.fin}.` : horarioTexto ? `Reparto ${horarioTexto}.` : undefined}>
              <select id="fechaEntrega" name="fechaEntrega" className="campo" value={fecha} onChange={(e) => setFecha(e.target.value)} aria-invalid={!!errores.fechaEntrega}>
                <option value="">Elige una fecha</option>
                {d.fechas.map((f) => (
                  <option key={f.fecha} value={f.fecha} disabled={!f.disponible}>
                    {fechaLarga(f.fecha)}{f.disponible ? "" : ` — ${f.motivo ?? "no disponible"}`}
                  </option>
                ))}
              </select>
            </Campo>
          </div>
          {d.fechas.length === 0 && <p className="text-sm text-error">No hay fechas de reparto habilitadas en este momento. Escríbenos por WhatsApp.</p>}
          {fechaSel && !fechaSel.disponible && <p className="text-sm text-error">{fechaSel.motivo}</p>}
          <Campo id="direccion" etiqueta="Dirección completa" error={errores.direccion} ayuda="Calle, número y depto. u oficina.">
            <input id="direccion" name="direccion" className="campo" autoComplete="street-address" maxLength={200} aria-invalid={!!errores.direccion} />
          </Campo>
          <Campo id="referencias" etiqueta="Referencias para llegar (opcional)" ayuda="Ej.: portón verde, frente a la plaza, timbre 2.">
            <input id="referencias" name="referencias" className="campo" maxLength={300} />
          </Campo>
          <Campo id="instrucciones" etiqueta="Instrucciones de entrega (opcional)" ayuda="Ej.: dejar en conserjería, llamar al llegar.">
            <textarea id="instrucciones" name="instrucciones" className="campo" rows={2} maxLength={500} />
          </Campo>
          <div className="rounded-lg bg-celeste p-3 text-sm">
            <p>¿Estás ahora en la dirección de entrega? Compartir tu ubicación nos ayuda a planificar la ruta.</p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <button type="button" className="boton boton-secundario" onClick={usarUbicacion}>Usar mi ubicación actual</button>
              {geo && <button type="button" className="text-sm underline" onClick={() => { setGeo(null); setGeoMsg(null); }}>Quitar ubicación</button>}
            </div>
            {geoMsg && <p className="mt-2" role="status">{geoMsg}</p>}
          </div>
        </Seccion>

        <Seccion n={3} titulo={interno ? "Datos del cliente" : "Tus datos"}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Campo id="solicitanteNombre" etiqueta={interno ? "Nombre del cliente" : "Tu nombre"} error={errores.solicitanteNombre}>
              <input id="solicitanteNombre" name="solicitanteNombre" className="campo" autoComplete="name" maxLength={120} aria-invalid={!!errores.solicitanteNombre} />
            </Campo>
            <Campo id="solicitanteTelefono" etiqueta={interno ? "Teléfono del cliente" : "Tu teléfono"} error={errores.solicitanteTelefono} ayuda={interno ? "Lo llamaremos a este número para confirmar." : "Te llamaremos a este número para confirmar."}>
              <input id="solicitanteTelefono" name="solicitanteTelefono" className="campo" type="tel" inputMode="tel" autoComplete="tel" placeholder="+56 9 1234 5678" maxLength={20} aria-invalid={!!errores.solicitanteTelefono} />
            </Campo>
          </div>
          <Campo id="solicitanteCorreo" etiqueta="Correo (opcional)" error={errores.solicitanteCorreo}>
            <input id="solicitanteCorreo" name="solicitanteCorreo" className="campo" type="email" autoComplete="email" maxLength={254} />
          </Campo>
          <label className="flex items-center gap-3 rounded-lg border border-celeste-borde p-3">
            <input type="checkbox" className="h-5 w-5 accent-agua" checked={mismo} onChange={(e) => setMismo(e.target.checked)} />
            <span className="font-semibold">Quien solicita también recibe</span>
          </label>
          {!mismo && (
            <div className="grid gap-4 rounded-lg bg-celeste p-4 sm:grid-cols-2">
              <Campo id="destinatarioNombre" etiqueta="Nombre de quien recibe" error={errores.destinatarioNombre}>
                <input id="destinatarioNombre" name="destinatarioNombre" className="campo" maxLength={120} aria-invalid={!!errores.destinatarioNombre} />
              </Campo>
              <Campo id="destinatarioTelefono" etiqueta="Teléfono de quien recibe" error={errores.destinatarioTelefono}>
                <input id="destinatarioTelefono" name="destinatarioTelefono" className="campo" type="tel" inputMode="tel" placeholder="+56 9 1234 5678" maxLength={20} aria-invalid={!!errores.destinatarioTelefono} />
              </Campo>
            </div>
          )}
        </Seccion>

        <Seccion n={4} titulo="Pago y confirmación">
          <div id="medioPago" tabIndex={-1} role="radiogroup" aria-label="Medio de pago" className="grid gap-3 sm:grid-cols-2">
            {d.mediosPago.map((m) => (
              <label key={m} className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 ${medio === m ? "border-agua bg-celeste" : "border-celeste-borde"}`}>
                <input type="radio" name="medioPago" value={m} checked={medio === m} onChange={() => setMedio(m)} className="mt-1 h-4 w-4 accent-agua" />
                <span>
                  <span className="font-semibold">{ETIQUETA_MEDIO[m]}</span>
                  <span className="block text-sm text-marino-suave">
                    {m === "transferencia" ? "Puedes adjuntar el comprobante después; lo revisamos antes de confirmar." : "Pagas al recibir, según lo que acordemos al confirmar."}
                  </span>
                </span>
              </label>
            ))}
          </div>
          {errores.medioPago && <p className="text-sm text-error">{errores.medioPago}</p>}
          <Campo id="observaciones" etiqueta="Observaciones (opcional)">
            <textarea id="observaciones" name="observaciones" className="campo" rows={2} maxLength={500} />
          </Campo>
          <label className="flex items-start gap-3">
            <input type="checkbox" name="aceptaContacto" id="aceptaContacto" className="mt-1 h-5 w-5 accent-agua" />
            <span className="text-sm">
              {interno
                ? <>El cliente aceptó que lo contactemos por teléfono o WhatsApp para confirmar. El pedido queda <strong>pendiente de confirmación</strong> hasta que lo confirmemos.</>
                : <>Acepto que me contacten por teléfono o WhatsApp para confirmar el pedido. El pedido queda <strong>pendiente de confirmación</strong> hasta que lo confirmemos.</>}
            </span>
          </label>
          {errores.aceptaContacto && <p className="text-sm text-error">{errores.aceptaContacto}</p>}
        </Seccion>
      </div>

      <aside className="lg:sticky lg:top-6 lg:self-start" aria-live="polite">
        <div className="ticket">
          <div className="p-5">
            <h2 className="font-display text-2xl font-bold">{interno ? "Resumen del pedido" : "Tu pedido"}</h2>
            {!lineas.length && <p className="mt-2 text-sm text-marino-suave">Agrega productos para ver el total.</p>}
            {lineas.length > 0 && !comuna && <p className="mt-2 text-sm text-marino-suave">Elige la comuna para calcular el despacho y el total.</p>}
            {calculando && <p className="mt-2 text-sm text-marino-suave">Calculando…</p>}
            {cot && !cot.ok && !calculando && (
              <ul className="mt-3 space-y-1 rounded-lg bg-error-fondo p-3 text-sm text-error">{cot.errores.map((x) => <li key={x}>{x}</li>)}</ul>
            )}
            {cot?.ok && !calculando && (
              <ul className="mt-3 space-y-1 text-sm">
                {cot.lineas.map((l) => (
                  <li key={l.productoId} className="flex justify-between gap-3">
                    <span><strong className="tabular-nums">{l.cantidad} ×</strong> {l.nombre}</span>
                    <span className="tabular-nums">{clp(l.total)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {cot?.ok && !calculando && (
            <>
              <div className="ticket-corte" aria-hidden="true" />
              <dl className="space-y-1 p-5 text-sm">
                <div className="flex justify-between"><dt>Recargas</dt><dd className="tabular-nums">{clp(cot.subtotal)}</dd></div>
                {cot.envases > 0 && <div className="flex justify-between"><dt>Envases nuevos ({cot.lineas.reduce((a, l) => a + l.envasesComprados, 0)})</dt><dd className="tabular-nums">{clp(cot.envases)}</dd></div>}
                <div className="flex justify-between"><dt>Despacho a {comuna}</dt><dd className="tabular-nums">{cot.despacho === 0 ? "Sin costo" : clp(cot.despacho)}</dd></div>
                <div className="flex justify-between pt-2 text-lg font-bold"><dt>Total</dt><dd className="tabular-nums">{clp(cot.total)}</dd></div>
                <div className="flex justify-between text-xs text-marino-suave"><dt>Incluye IVA {Math.round(cot.tasaIva * 100)} %</dt><dd className="tabular-nums">{clp(cot.iva)}</dd></div>
              </dl>
            </>
          )}
          <div className="border-t border-celeste-borde p-5">
            {fueraDeHorario && <p role="note" className="mb-3 rounded-lg bg-aviso p-3 text-sm text-aviso-texto">{fueraDeHorario}</p>}
            {errorGeneral && <p role="alert" className="mb-3 rounded-lg bg-error-fondo p-3 text-sm text-error">{errorGeneral}</p>}
            {envio.tipo === "sin_conexion" && (
              <p role="alert" className="mb-3 rounded-lg bg-aviso p-3 text-sm text-aviso-texto">
                No pudimos confirmar que el pedido llegó. Revisa tu conexión y presiona <strong>Reintentar</strong>: no se duplicará.
              </p>
            )}
            {d.recibePedidos ? (
              <button type="submit" className="boton boton-primario w-full" disabled={envio.tipo === "enviando" || vendibles.length === 0}>
                {envio.tipo === "enviando" ? "Enviando…" : envio.tipo === "sin_conexion" ? "Reintentar" : "Enviar pedido"}
              </button>
            ) : (
              <>
                <p className="mb-3 rounded-lg bg-aviso p-3 text-sm text-aviso-texto">
                  Los pedidos en línea se habilitan al conectar la base de datos (modo demostración). Puedes enviarnos este pedido por WhatsApp.
                </p>
                <button type="button" className="boton boton-whatsapp w-full" disabled={!lineas.length}
                  onClick={() => formRef.current && window.open(enlaceWhatsApp(d.whatsapp, resumenWhatsApp(new FormData(formRef.current))), "_blank", "noopener")}>
                  Enviar por WhatsApp
                </button>
              </>
            )}
            <p className="mt-3 text-xs text-marino-suave">Al enviar, el pedido queda solicitado y pendiente de confirmación. Valores con IVA incluido; el total final lo calcula nuestro sistema.</p>
          </div>
        </div>
      </aside>
    </form>
  );
}
