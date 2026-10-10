"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { SolicitudPublica } from "@/lib/cotizador/servicio";
import { mensajeWhatsApp } from "@/lib/cotizador/whatsapp";
import { clp, fechaLarga } from "@/lib/formato";
import { enlaceWhatsApp } from "@/lib/enlaces";
import type { ProductoPublico } from "./tipos";
import { useCotizacion } from "./useCotizacion";
import { ResumenCotizacion } from "./ResumenCotizacion";
import { ErroresCotizacion } from "./ErroresCotizacion";
import { SolicitarFormal } from "./SolicitarFormal";

const FRECUENCIAS: { valor: SolicitudPublica["frecuencia"]; texto: string }[] = [
  { valor: "puntual", texto: "Compra puntual" },
  { valor: "semanal", texto: "Cada semana" },
  { valor: "quincenal", texto: "Cada 15 días" },
  { valor: "mensual", texto: "Cada mes" },
];

interface Props {
  productos: ProductoPublico[];
  comunas: string[];
  whatsapp: string;
  inicial: { cantidades: Record<string, number>; comuna: string };
}

function Cantidad({ id, valor, onCambio, etiqueta }: { id: string; valor: number; onCambio: (n: number) => void; etiqueta: string }) {
  return (
    <div className="flex items-center">
      <button type="button" className="h-11 w-11 rounded-l-lg border border-celeste-borde bg-white text-lg font-bold hover:bg-celeste" aria-label={`Quitar uno: ${etiqueta}`} onClick={() => onCambio(Math.max(0, valor - 1))}>−</button>
      <input
        id={id}
        type="number"
        inputMode="numeric"
        min={0}
        max={10000}
        value={valor === 0 ? "" : valor}
        placeholder="0"
        onChange={(e) => onCambio(Math.max(0, Math.min(10000, Math.floor(Number(e.target.value) || 0))))}
        className="h-11 w-16 border-y border-celeste-borde text-center tabular-nums [appearance:textfield] focus:outline-none focus-visible:outline-3 focus-visible:outline-agua [&::-webkit-inner-spin-button]:appearance-none"
      />
      <button type="button" className="h-11 w-11 rounded-r-lg border border-celeste-borde bg-white text-lg font-bold hover:bg-celeste" aria-label={`Agregar uno: ${etiqueta}`} onClick={() => onCambio(Math.min(10000, valor + 1))}>+</button>
    </div>
  );
}

export function Cotizador({ productos, comunas, whatsapp, inicial }: Props) {
  const uid = useId();
  const [cantidades, setCantidades] = useState<Record<string, number>>(inicial.cantidades);
  const [comuna, setComuna] = useState(inicial.comuna);
  const [frecuencia, setFrecuencia] = useState<SolicitudPublica["frecuencia"]>("puntual");
  const [fecha, setFecha] = useState("");
  const [primeraFecha, setPrimeraFecha] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const { estado, solicitar } = useCotizacion();
  const [ultima, setUltima] = useState<SolicitudPublica | null>(null);
  const resultadoRef = useRef<HTMLElement>(null);

  // En celular el resultado queda bajo el formulario: lo llevamos a la vista al recibirlo.
  useEffect(() => {
    if (estado.fase !== "listo" && estado.fase !== "error") return;
    const el = resultadoRef.current;
    if (!el) return;
    const { top, bottom } = el.getBoundingClientRect();
    if (top > window.innerHeight * 0.5 || bottom < 0) {
      const suave = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      el.scrollIntoView({ behavior: suave ? "smooth" : "auto", block: "start" });
    }
  }, [estado]);

  useEffect(() => {
    fetch("/api/disponibilidad")
      .then((r) => r.json())
      .then((d: { primeraFecha: string }) => setPrimeraFecha(d.primeraFecha))
      .catch(() => setPrimeraFecha(null));
  }, []);

  const lineas = Object.entries(cantidades)
    .filter(([, n]) => n > 0)
    .map(([productoId, cantidad]) => ({ productoId, cantidad }));

  function enviar(e: React.FormEvent) {
    e.preventDefault();
    if (lineas.length === 0) return setAviso("Agrega al menos un producto.");
    if (!comuna) return setAviso("Elige la comuna de despacho.");
    setAviso(null);
    const s: SolicitudPublica = { comuna, lineas, frecuencia, fechaEntrega: fecha || null };
    setUltima(s);
    void solicitar(s);
  }

  const respuesta = estado.fase === "listo" ? estado.respuesta : null;
  const bidones = productos.filter((p) => p.categoria === "bidon");
  const dispensadores = productos.filter((p) => p.categoria !== "bidon");

  const grupo = (titulo: string, lista: ProductoPublico[]) => (
    <fieldset>
      <legend className="font-display text-xl font-bold">{titulo}</legend>
      <ul className="mt-3 divide-y divide-celeste-borde rounded-xl border border-celeste-borde bg-white">
        {lista.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <label htmlFor={`${uid}-${p.id}`} className="min-w-0 flex-1">
              <span className="block font-semibold">{p.nombre}</span>
              <span className="block text-sm text-marino-suave">
                {p.precioNeto === null ? "Precio por confirmar" : `${clp(p.precioNeto)} + IVA c/u`}
                {p.esPrecioDemo && " (demo)"}
              </span>
            </label>
            <Cantidad id={`${uid}-${p.id}`} etiqueta={p.nombre} valor={cantidades[p.id] ?? 0} onCambio={(n) => setCantidades((c) => ({ ...c, [p.id]: n }))} />
          </li>
        ))}
      </ul>
    </fieldset>
  );

  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)] lg:items-start">
      <form onSubmit={enviar} className="space-y-8" noValidate>
        {grupo("Bidones", bidones)}
        {grupo("Dispensadores", dispensadores)}

        <fieldset className="space-y-5">
          <legend className="font-display text-xl font-bold">Despacho</legend>
          <div>
            <label htmlFor={`${uid}-comuna`} className="mb-1 block font-semibold">Comuna</label>
            <select id={`${uid}-comuna`} className="campo" value={comuna} onChange={(e) => setComuna(e.target.value)}>
              <option value="">Elige una comuna de la Región Metropolitana</option>
              {comunas.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor={`${uid}-fecha`} className="mb-1 block font-semibold">Fecha de entrega</label>
            <input id={`${uid}-fecha`} type="date" className="campo" min={primeraFecha ?? undefined} value={fecha} onChange={(e) => setFecha(e.target.value)} aria-describedby={`${uid}-fecha-ayuda`} />
            <p id={`${uid}-fecha-ayuda`} className="mt-1 text-sm text-marino-suave">
              {primeraFecha ? `Si la dejas en blanco, usamos la primera disponible: ${fechaLarga(primeraFecha)}.` : "Si la dejas en blanco, usamos la primera fecha disponible."}{" "}
              Pedidos con 24 horas de anticipación.
            </p>
          </div>
          <div role="radiogroup" aria-labelledby={`${uid}-frec`}>
            <p id={`${uid}-frec`} className="mb-2 font-semibold">¿Cada cuánto lo necesitas?</p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {FRECUENCIAS.map((f) => (
                <label key={f.valor} className={`flex min-h-11 cursor-pointer items-center justify-center rounded-lg border px-3 text-center text-sm font-medium ${frecuencia === f.valor ? "border-agua bg-celeste" : "border-celeste-borde bg-white"}`} style={{ borderWidth: 1.5 }}>
                  <input type="radio" name="frecuencia" value={f.valor} checked={frecuencia === f.valor} onChange={() => setFrecuencia(f.valor)} className="sr-only" />
                  {f.texto}
                </label>
              ))}
            </div>
          </div>
        </fieldset>

        {aviso && <p role="alert" className="font-semibold text-error">{aviso}</p>}
        <button type="submit" className="boton boton-primario w-full text-lg sm:w-auto" disabled={estado.fase === "cargando"}>
          {estado.fase === "cargando" ? "Calculando…" : "Calcular cotización"}
        </button>
      </form>

      <aside ref={resultadoRef} aria-live="polite" className="scroll-mt-4 lg:sticky lg:top-6">
        {estado.fase === "inicial" && (
          <div className="rounded-xl border-2 border-dashed border-celeste-borde p-6 text-marino-suave">
            <p className="font-display text-xl font-bold text-marino">Tu cotización aparecerá aquí</p>
            <p className="mt-2 text-sm">Elige productos y comuna, y presiona “Calcular cotización”. Verás el detalle con IVA y la fecha de entrega.</p>
          </div>
        )}
        {estado.fase === "error" && <p role="alert" className="rounded-xl bg-error-fondo p-4 text-error">{estado.mensaje}</p>}
        {respuesta && !respuesta.ok && <ErroresCotizacion r={respuesta} whatsapp={whatsapp} />}
        {respuesta?.ok && (
          <div className="ticket overflow-hidden">
            <div className="bg-celeste px-5 py-4 sm:px-6">
              <p className="font-display text-xl font-bold">Cotización referencial</p>
              <p className="text-sm text-marino-suave">
                Sin folio ni validez comercial. Para recibir una cotización formal en PDF, solicítala con tu cuenta.
                {respuesta.cotizacion.usaDatosDemo && " Incluye precios de demostración."}
              </p>
            </div>
            <ResumenCotizacion c={respuesta.cotizacion} />
            <div className="space-y-3 border-t border-celeste-borde px-5 py-4 sm:px-6">
              {ultima && <SolicitarFormal solicitud={ultima} />}
              <a href={enlaceWhatsApp(whatsapp, mensajeWhatsApp(respuesta.cotizacion, clp))} className="boton boton-whatsapp w-full" target="_blank" rel="noopener noreferrer">
                Enviar este pedido por WhatsApp
              </a>
              <p className="mt-2 text-xs text-marino-suave">Un ejecutivo confirmará precios, disponibilidad y fecha antes de despachar.</p>
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}
