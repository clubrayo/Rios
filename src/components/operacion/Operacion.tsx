"use client";

import { useState } from "react";
import type { ConfigDomicilio } from "@/lib/domicilio/tipos";
import type { HorarioSemana } from "@/lib/chile/horario-semana";
import { leerCoordenadas } from "@/lib/portal/esquemas-operacion";
import { clp, fechaLarga } from "@/lib/formato";
import { Mensajes, useAccion } from "./useAccion";

const DIAS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];

export interface ConfigOperacionVista {
  horarioReparto: HorarioSemana;
  horarioAtencion: HorarioSemana;
  anticipacionHoras: number;
  anticipacionCambioHoras: number;
  calendarioConfirmado: boolean;
  pedidoMinimoEmpresas: number;
  mediosGenerales: string[];
  domicilio: ConfigDomicilio;
}

/** Editor de horario por día: casilla para activar el día y horas de inicio y término. */
function HorarioDias({ prefijo, valor }: { prefijo: string; valor: HorarioSemana }) {
  return (
    <div className="max-w-xl divide-y divide-celeste-borde rounded-lg border border-celeste-borde">
      {DIAS.map((d, i) => {
        const v = valor[String(i + 1) as keyof HorarioSemana];
        return (
          <fieldset key={d} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
            <legend className="sr-only">{d}</legend>
            <label className="flex w-14 items-center gap-1.5 font-semibold">
              <input type="checkbox" name={`${prefijo}-${i + 1}`} defaultChecked={!!v} className="h-4 w-4 accent-agua" /> {d}
            </label>
            <input type="time" name={`${prefijo}-${i + 1}-inicio`} defaultValue={v?.inicio ?? ""} aria-label={`${d}: desde`} className="campo h-9 min-h-0 w-36 py-1" />
            <span aria-hidden="true">a</span>
            <input type="time" name={`${prefijo}-${i + 1}-fin`} defaultValue={v?.fin ?? ""} aria-label={`${d}: hasta`} className="campo h-9 min-h-0 w-36 py-1" />
          </fieldset>
        );
      })}
    </div>
  );
}

/** Lee el editor de horario: solo los días marcados. */
function leerHorario(f: FormData, prefijo: string): HorarioSemana | string {
  const h: HorarioSemana = {};
  for (let i = 1; i <= 7; i++) {
    if (f.get(`${prefijo}-${i}`) !== "on") continue;
    const inicio = String(f.get(`${prefijo}-${i}-inicio`) ?? "").slice(0, 5);
    const fin = String(f.get(`${prefijo}-${i}-fin`) ?? "").slice(0, 5);
    if (!inicio || !fin) return `Completa el horario de ${DIAS[i - 1]}.`;
    if (fin <= inicio) return `En ${DIAS[i - 1]} la hora de término debe ser posterior a la de inicio.`;
    h[String(i) as keyof HorarioSemana] = { inicio, fin };
  }
  return h;
}

const num = (f: FormData, k: string) => Number(String(f.get(k) ?? "").replace(",", "."));
const opc = (f: FormData, k: string) => (String(f.get(k) ?? "").trim() === "" ? null : num(f, k));

export function FormularioOperacion({ c }: { c: ConfigOperacionVista }) {
  const { ejecutar, ocupado, error, setError, aviso, setAviso } = useAccion();
  const d = c.domicilio;
  return (
    <form className="space-y-6" onSubmit={async (e) => {
      e.preventDefault();
      const f = new FormData(e.currentTarget);
      const coord = String(f.get("deposito") ?? "").trim();
      const dep = coord ? leerCoordenadas(coord) : null;
      if (coord && !dep) return setError("Escribe las coordenadas del punto de salida como “-33.43, -70.70”.");
      const reparto = leerHorario(f, "rep");
      if (typeof reparto === "string") return setError(reparto);
      if (!Object.keys(reparto).length) return setError("Marca al menos un día de reparto.");
      const atencion = leerHorario(f, "ate");
      if (typeof atencion === "string") return setError(atencion);
      const r = await ejecutar("/api/portal/operacion", {
        horarioReparto: reparto,
        horarioAtencion: atencion,
        anticipacionHoras: num(f, "anticipacionHoras"),
        anticipacionCambioHoras: num(f, "anticipacionCambioHoras"),
        calendarioConfirmado: f.get("calendarioConfirmado") === "on",
        pedidoMinimoEmpresas: num(f, "pedidoMinimoEmpresas"),
        domicilio: {
          habilitado: f.get("habilitado") === "on",
          mediosPago: f.getAll("mediosPago"),
          despacharConPagoPendiente: f.get("despacharConPagoPendiente") === "on",
          montoMinimoNeto: num(f, "montoMinimoNeto"),
          unidadesMinimas: num(f, "unidadesMinimas"),
          maxUnidadesPorPedido: num(f, "maxUnidadesPorPedido"),
          capacidadDiariaUnidades: opc(f, "capacidadDiariaUnidades"),
          maxPendientesPorTelefono: num(f, "maxPendientesPorTelefono"),
          diasReservaMax: num(f, "diasReservaMax"),
          depositoDireccion: String(f.get("depositoDireccion") ?? "").trim() || null,
          depositoLat: dep?.lat ?? null,
          depositoLng: dep?.lng ?? null,
          regresarAlDeposito: f.get("regresarAlDeposito") === "on",
        },
      }, "PUT");
      if (r) setAviso("Configuración guardada.");
    }}>
      <section className="rounded-xl border border-celeste-borde bg-white p-5">
        <h2 className="text-xl font-bold">Días y horario de reparto</h2>
        <p className="mt-1 text-sm text-marino-suave">Los días marcados son días de reparto. El “día hábil siguiente” (pedido no entregado) y las fechas que ve el cliente salen de aquí y de los feriados. Si un pedido queda listo después de la hora de término de un día, pasa al siguiente.</p>
        <div className="mt-4 space-y-4">
          <HorarioDias prefijo="rep" valor={c.horarioReparto} />
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="text-sm font-semibold">Anticipación mínima (horas)<input name="anticipacionHoras" type="number" min={0} max={168} defaultValue={c.anticipacionHoras} className="campo mt-1" /></label>
            <label className="text-sm font-semibold sm:col-span-2">Anticipación para cambiar un pedido a hoy (horas)<input name="anticipacionCambioHoras" type="number" min={0} max={168} defaultValue={c.anticipacionCambioHoras} className="campo mt-1" /><span className="mt-1 block text-xs font-normal text-marino-suave">Al cambiar la fecha de un pedido a hoy desde el portal (p. ej. el repartidor ya está en ruta), deben quedar al menos estas horas antes del término del reparto de hoy. 0 = hasta la hora de término. No afecta a los pedidos de clientes, que siguen con la anticipación mínima.</span></label>
            <label className="text-sm font-semibold">Pedido mínimo de empresas (bidones)<input name="pedidoMinimoEmpresas" type="number" min={0} max={10000} defaultValue={c.pedidoMinimoEmpresas} className="campo mt-1" /></label>
          </div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="calendarioConfirmado" defaultChecked={c.calendarioConfirmado} className="h-4 w-4 accent-agua" /> Confirmo que los días de reparto y feriados son los reales (quita el aviso “referencial” del sitio)</label>
        </div>
      </section>

      <section className="rounded-xl border border-celeste-borde bg-white p-5">
        <h2 className="text-xl font-bold">Horario de atención telefónica</h2>
        <p className="mt-1 text-sm text-marino-suave">Se usa para decirle al cliente cuándo lo llamarán para confirmar. Si no marcas ningún día, el sitio dice “en horario laboral” sin indicar horas.</p>
        <div className="mt-4"><HorarioDias prefijo="ate" valor={c.horarioAtencion} /></div>
      </section>

      <section className="rounded-xl border border-celeste-borde bg-white p-5">
        <h2 className="text-xl font-bold">Pedidos a domicilio</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <label className="flex items-center gap-2 text-sm font-semibold sm:col-span-2 lg:col-span-3"><input type="checkbox" name="habilitado" defaultChecked={d.habilitado} className="h-4 w-4 accent-agua" /> Recibir pedidos en línea</label>
          <fieldset className="text-sm sm:col-span-2 lg:col-span-3">
            <legend className="font-semibold">Medios de pago a domicilio</legend>
            <div className="mt-1 flex gap-4">
              {["transferencia", "efectivo"].map((m) => (
                <label key={m} className="flex items-center gap-2"><input type="checkbox" name="mediosPago" value={m} defaultChecked={d.mediosPago.includes(m as "efectivo")} className="h-4 w-4 accent-agua" /> {m}</label>
              ))}
            </div>
            <p className="mt-1 text-xs text-marino-suave">Sin marcar ninguno se usan los generales: {c.mediosGenerales.join(", ")}.</p>
          </fieldset>
          <label className="flex items-center gap-2 text-sm sm:col-span-2 lg:col-span-3"><input type="checkbox" name="despacharConPagoPendiente" defaultChecked={d.despacharConPagoPendiente} className="h-4 w-4 accent-agua" /> Un pedido confirmado puede salir a reparto con el pago pendiente (cobro al entregar)</label>
          <label className="text-sm font-semibold">Monto mínimo neto ($)<input name="montoMinimoNeto" type="number" min={0} defaultValue={d.montoMinimoNeto} className="campo mt-1" /></label>
          <label className="text-sm font-semibold">Mínimo de bidones a domicilio<input name="unidadesMinimas" type="number" min={0} defaultValue={d.unidadesMinimas} className="campo mt-1" /></label>
          <label className="text-sm font-semibold">Máximo de unidades por pedido<input name="maxUnidadesPorPedido" type="number" min={1} defaultValue={d.maxUnidadesPorPedido} className="campo mt-1" /></label>
          <label className="text-sm font-semibold">Capacidad diaria (unidades de carga)<input name="capacidadDiariaUnidades" type="number" min={1} step="0.5" defaultValue={d.capacidadDiariaUnidades ?? ""} placeholder="Sin tope" className="campo mt-1" /></label>
          <label className="text-sm font-semibold">Pedidos sin confirmar por teléfono<input name="maxPendientesPorTelefono" type="number" min={1} defaultValue={d.maxPendientesPorTelefono} className="campo mt-1" /></label>
          <label className="text-sm font-semibold">Reservar hasta (días)<input name="diasReservaMax" type="number" min={1} max={120} defaultValue={d.diasReservaMax} className="campo mt-1" /></label>
        </div>
      </section>

      <section className="rounded-xl border border-celeste-borde bg-white p-5">
        <h2 className="text-xl font-bold">Punto de salida y regreso</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <label className="text-sm font-semibold">Dirección<input name="depositoDireccion" defaultValue={d.depositoDireccion ?? ""} maxLength={200} className="campo mt-1" /></label>
          <label className="text-sm font-semibold">Coordenadas (latitud, longitud)
            <input name="deposito" defaultValue={d.depositoLat !== null ? `${d.depositoLat}, ${d.depositoLng}` : ""} placeholder="-33.43, -70.70" className="campo mt-1" />
            <span className="mt-1 block text-xs font-normal text-marino-suave">En Google Maps: clic derecho sobre la bodega y copia los números.</span>
          </label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="regresarAlDeposito" defaultChecked={d.regresarAlDeposito} className="h-4 w-4 accent-agua" /> Los vehículos regresan al punto de salida</label>
        </div>
      </section>

      <div className="flex items-center gap-3">
        <button className="boton boton-primario" disabled={ocupado}>Guardar configuración</button>
      </div>
      <Mensajes error={error} aviso={aviso} />
    </form>
  );
}

export function FechasCalendario({ sinEntrega, extra }: { sinEntrega: { fecha: string; motivo: string }[]; extra: { fecha: string; motivo: string }[] }) {
  const { ejecutar, ocupado, error } = useAccion();
  const lista = (tipo: "sin_entrega" | "extra", filas: { fecha: string; motivo: string }[]) => (
    filas.length === 0 ? <p className="text-sm text-marino-suave">Ninguna.</p> : (
      <ul className="divide-y divide-celeste-borde text-sm">
        {filas.map((x) => (
          <li key={x.fecha} className="flex items-center justify-between gap-2 py-1.5">
            <span><strong>{fechaLarga(x.fecha)}</strong> {x.fecha.slice(0, 4)} · {x.motivo}</span>
            <button type="button" className="text-error underline" disabled={ocupado} onClick={() => ejecutar("/api/portal/operacion/fechas", { tipo, fecha: x.fecha }, "DELETE")}>Quitar</button>
          </li>
        ))}
      </ul>
    )
  );
  return (
    <section className="rounded-xl border border-celeste-borde bg-white p-5">
      <h2 className="text-xl font-bold">Feriados y excepciones</h2>
      <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={async (e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const f = new FormData(form);
        if (await ejecutar("/api/portal/operacion/fechas", { tipo: f.get("tipo"), fecha: f.get("fecha"), motivo: f.get("motivo") })) form.reset();
      }}>
        <label className="text-sm font-semibold">Fecha<input name="fecha" type="date" required className="campo mt-1" /></label>
        <label className="text-sm font-semibold">Tipo
          <select name="tipo" className="campo mt-1"><option value="sin_entrega">Sin reparto (feriado)</option><option value="extra">Con reparto (día extra)</option></select>
        </label>
        <label className="text-sm font-semibold">Motivo<input name="motivo" required minLength={2} maxLength={200} className="campo mt-1" placeholder="Ej.: Fiestas Patrias" /></label>
        <button className="boton boton-primario" disabled={ocupado}>Agregar</button>
      </form>
      <Mensajes error={error} />
      <div className="mt-4 grid gap-6 sm:grid-cols-2">
        <div><h3 className="mb-1 font-semibold">Sin reparto</h3>{lista("sin_entrega", sinEntrega)}</div>
        <div><h3 className="mb-1 font-semibold">Días extra con reparto</h3>{lista("extra", extra)}</div>
      </div>
      <p className="mt-3 text-xs text-marino-suave">Los feriados de Chile no se cargan automáticamente: agrégalos aquí (un feriado siempre gana sobre un día habitual o extra).</p>
    </section>
  );
}

export interface ProductoOperacionVista {
  sku: string;
  nombre: string;
  precioNeto: number | null;
  esPrecioDemo: boolean;
  activo: boolean;
  ventaDomicilio: boolean;
  retornable: boolean;
  precioEnvaseNeto: number | null;
  precioDomicilio: number | null;
  precioEnvaseDomicilio: number | null;
  unidadesCarga: number;
}

/** Edición de un producto: precios de empresas (neto + IVA) y de domicilio (finales), envases y carga. */
export function FilaProducto({ p }: { p: ProductoOperacionVista }) {
  const { ejecutar, ocupado, error, aviso, setAviso } = useAccion();
  const [ret, setRet] = useState(p.retornable);
  return (
    <form className="border-b border-celeste-borde py-4" onSubmit={async (e) => {
      e.preventDefault();
      const f = new FormData(e.currentTarget);
      const r = await ejecutar(`/api/portal/operacion/productos/${p.sku}`, {
        precioNeto: opc(f, "precio"),
        esPrecioDemo: f.get("demo") === "on",
        activo: f.get("activo") === "on",
        ventaDomicilio: f.get("domicilio") === "on",
        retornable: ret,
        precioEnvaseNeto: ret ? opc(f, "envase") : null,
        precioDomicilio: opc(f, "precioDom"),
        precioEnvaseDomicilio: ret ? opc(f, "envaseDom") : null,
        unidadesCarga: num(f, "carga"),
      }, "PUT");
      if (r) setAviso("Guardado.");
    }}>
      <div className="flex flex-wrap items-baseline gap-2">
        <p className="font-semibold">{p.nombre}</p><p className="text-xs text-marino-suave">{p.sku}</p>
      </div>
      <div className="mt-2 grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-[repeat(4,minmax(0,1fr))_repeat(4,auto)_auto]">
        <label className="text-xs font-semibold">Empresas: precio neto (+ IVA)<input name="precio" type="number" min={0} defaultValue={p.precioNeto ?? ""} className="campo mt-1" /></label>
        <label className="text-xs font-semibold">Empresas: envase nuevo neto<input name="envase" type="number" min={0} disabled={!ret} defaultValue={p.precioEnvaseNeto ?? ""} placeholder="No se vende" className="campo mt-1" /></label>
        <label className="text-xs font-semibold">Domicilio: precio final (IVA incl.)<input name="precioDom" type="number" min={0} defaultValue={p.precioDomicilio ?? ""} placeholder="Sin precio" className="campo mt-1" /></label>
        <label className="text-xs font-semibold">Domicilio: envase nuevo final<input name="envaseDom" type="number" min={0} disabled={!ret} defaultValue={p.precioEnvaseDomicilio ?? ""} placeholder="No se vende" className="campo mt-1" /></label>
        <label className="flex items-center gap-1.5 text-xs"><input type="checkbox" checked={ret} onChange={(e) => setRet(e.target.checked)} className="h-4 w-4 accent-agua" /> Envase retornable</label>
        <label className="flex items-center gap-1.5 text-xs"><input type="checkbox" name="domicilio" defaultChecked={p.ventaDomicilio} className="h-4 w-4 accent-agua" /> Venta a domicilio</label>
        <label className="flex items-center gap-1.5 text-xs"><input type="checkbox" name="activo" defaultChecked={p.activo} className="h-4 w-4 accent-agua" /> Activo</label>
        <label className="flex items-center gap-1.5 text-xs"><input type="checkbox" name="demo" defaultChecked={p.esPrecioDemo} className="h-4 w-4 accent-agua" /> Precio empresas de demostración</label>
        <label className="text-xs font-semibold">Carga (u.)<input name="carga" type="number" min={0.1} step="0.1" defaultValue={p.unidadesCarga} className="campo mt-1 w-20" /></label>
      </div>
      <div className="mt-2 flex items-center gap-3">
        <button className="boton boton-secundario" disabled={ocupado}>Guardar</button>
        <Mensajes error={error} aviso={aviso} />
      </div>
    </form>
  );
}

export function FilaCobertura({ comuna, costo, activa }: { comuna: string; costo: number; activa: boolean }) {
  const { ejecutar, ocupado, error, aviso, setAviso } = useAccion();
  return (
    <form className="flex flex-wrap items-center gap-2 py-1.5 text-sm" onSubmit={async (e) => {
      e.preventDefault();
      const f = new FormData(e.currentTarget);
      if (await ejecutar("/api/portal/operacion/cobertura", { comuna, costoDespachoNeto: num(f, "costo"), activa: f.get("activa") === "on" }, "PUT")) setAviso("✓");
    }}>
      <span className="w-40 font-semibold">{comuna}</span>
      <label className="flex items-center gap-1">Despacho neto $<input name="costo" type="number" min={0} defaultValue={costo} className="campo h-9 min-h-0 w-24 py-1" /></label>
      <label className="flex items-center gap-1"><input type="checkbox" name="activa" defaultChecked={activa} className="h-4 w-4 accent-agua" /> Con cobertura</label>
      <button className="boton boton-secundario min-h-0 py-1 text-sm" disabled={ocupado}>Guardar</button>
      {aviso && <span className="text-hoja">{aviso}</span>}
      {error && <span className="text-error">{error}</span>}
      <span className="sr-only">{clp(costo)}</span>
    </form>
  );
}
