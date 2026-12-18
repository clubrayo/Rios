"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { enviarJson } from "@/lib/http-cliente";
import { clp } from "@/lib/formato";
import { esquemaProducto, finalDesdeNeto, netoDesdeFinal, type ProductoAdmin } from "@/lib/productos/esquema";

interface CategoriaOpcion { codigo: string; nombre: string; activa: boolean; cuentaMinimo: boolean }

interface Props {
  /** null = producto nuevo. */
  producto: ProductoAdmin | null;
  categorias: CategoriaOpcion[];
  tasaIva: number;
}

const entero = (s: FormDataEntryValue | null): number | null => {
  const t = String(s ?? "").trim().replace(/\./g, "");
  if (t === "") return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
};

function nuevaClave() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => (+c ^ (Math.random() * 16) >> (+c / 4)).toString(16));
}

/**
 * Alta y edición de un producto. Los precios se muestran con su regla de canal:
 * empresas en NETO (+ IVA al cotizar) y domicilio en precio FINAL (IVA incluido).
 * El servidor y la base validan todo otra vez; aquí solo se ayuda a llenar bien.
 */
export function FormularioProducto({ producto, categorias, tasaIva }: Props) {
  const router = useRouter();
  const nuevo = producto === null;
  const clave = useRef(nuevaClave());
  const [version, setVersion] = useState(producto?.actualizadoEn ?? "");
  // Si el producto cambió por otra acción de esta página (p. ej. habilitar), se adopta la versión nueva.
  useEffect(() => { if (producto) setVersion(producto.actualizadoEn); }, [producto?.actualizadoEn]); // eslint-disable-line react-hooks/exhaustive-deps
  const [neto, setNeto] = useState<number | null>(producto?.precioNeto ?? null);
  const [final, setFinal] = useState<number | null>(producto?.precioDomicilio ?? null);
  const [retornable, setRetornable] = useState(producto?.retornable ?? false);
  const [controlaStock, setControlaStock] = useState(producto?.controlaStock ?? false);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflicto, setConflicto] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const opciones = categorias.filter((c) => c.activa || c.codigo === producto?.categoria);
  const pct = Math.round(tasaIva * 100);

  async function enviar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setAviso(null);
    setConflicto(false);
    const f = new FormData(e.currentTarget);
    const datos = {
      sku: String(f.get("sku") ?? producto?.sku ?? ""),
      nombre: String(f.get("nombre") ?? ""),
      descripcion: String(f.get("descripcion") ?? "").trim() || null,
      presentacion: String(f.get("presentacion") ?? "").trim() || null,
      categoria: String(f.get("categoria") ?? ""),
      ventaEmpresas: f.get("ventaEmpresas") === "on",
      ventaDomicilio: f.get("ventaDomicilio") === "on",
      precioNeto: entero(f.get("precioNeto")),
      esPrecioDemo: f.get("esPrecioDemo") === "on",
      precioDomicilio: entero(f.get("precioDomicilio")),
      retornable,
      precioEnvaseNeto: retornable ? entero(f.get("precioEnvaseNeto")) : null,
      precioEnvaseDomicilio: retornable ? entero(f.get("precioEnvaseDomicilio")) : null,
      unidadesCarga: Number(String(f.get("unidadesCarga") ?? "").replace(",", ".")),
      controlaStock,
      stockDisponible: controlaStock ? (entero(f.get("stockDisponible")) ?? 0) : (producto?.stockDisponible ?? 0),
      orden: entero(f.get("orden")) ?? undefined,
    };
    const v = esquemaProducto.safeParse(datos);
    if (!v.success) {
      setError(v.error.issues[0]?.message ?? "Revisa los datos.");
      return;
    }
    setOcupado(true);
    const r = nuevo
      ? await enviarJson<{ id: string }>("/api/portal/productos", "POST", { producto: v.data, clave: clave.current })
      : await enviarJson<{ version: string; sinCambios: boolean }>(`/api/portal/productos/${producto.id}`, "PUT", { producto: v.data, version });
    setOcupado(false);
    if (!r.datos.ok) {
      if (r.estado === 409 && !nuevo) setConflicto(true);
      setError(r.datos.error ?? "No se pudo guardar.");
      return;
    }
    if (nuevo) {
      router.push(`/portal/productos/${(r.datos as { id: string }).id}`);
      return;
    }
    const d = r.datos as { version: string; sinCambios: boolean };
    setVersion(d.version);
    setAviso(d.sinCambios ? "No había cambios que guardar." : "Guardado. Los pedidos y cotizaciones anteriores conservan sus valores.");
    router.refresh();
  }

  return (
    <form onSubmit={enviar} noValidate className="space-y-6">
      <section className="rounded-xl border border-celeste-borde bg-white p-5" aria-labelledby="t-datos">
        <h2 id="t-datos" className="text-xl font-bold">Datos del producto</h2>
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          <label className="text-sm font-semibold">Código (SKU)
            {nuevo
              ? <input name="sku" required maxLength={30} autoCapitalize="characters" placeholder="Ej.: BID-20" className="campo mt-1 uppercase" />
              : <input value={producto.sku} readOnly aria-readonly className="campo mt-1 bg-slate-50" />}
            <span className="mt-1 block text-xs font-normal text-marino-suave">{nuevo ? "Letras, números y guiones. No se puede cambiar después: identifica el producto en pedidos y cotizaciones." : "El código no cambia: identifica el producto en pedidos y cotizaciones."}</span>
          </label>
          <label className="text-sm font-semibold">Nombre
            <input name="nombre" required maxLength={120} defaultValue={producto?.nombre ?? ""} className="campo mt-1" />
          </label>
          <label className="text-sm font-semibold">Categoría
            <select name="categoria" required defaultValue={producto?.categoria ?? ""} className="campo mt-1">
              <option value="" disabled>Elige una categoría</option>
              {opciones.map((c) => <option key={c.codigo} value={c.codigo}>{c.nombre}{c.activa ? "" : " (desactivada)"}{c.cuentaMinimo ? " · cuenta para el mínimo de bidones" : ""}</option>)}
            </select>
          </label>
          <label className="text-sm font-semibold">Presentación o capacidad
            <input name="presentacion" maxLength={60} defaultValue={producto?.presentacion ?? ""} placeholder="Ej.: 20 L" className="campo mt-1" />
          </label>
          <label className="text-sm font-semibold sm:col-span-2">Descripción
            <textarea name="descripcion" maxLength={500} rows={2} defaultValue={producto?.descripcion ?? ""} className="campo mt-1" />
          </label>
        </div>
      </section>

      <section className="rounded-xl border border-celeste-borde bg-white p-5" aria-labelledby="t-canales">
        <h2 id="t-canales" className="text-xl font-bold">Dónde se vende</h2>
        <p className="mt-1 text-sm text-marino-suave">Un producto habilitado solo se ofrece en los canales marcados. Sin canal, no aparece en ningún formulario.</p>
        <div className="mt-3 flex flex-wrap gap-6">
          <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" name="ventaEmpresas" defaultChecked={producto?.ventaEmpresas ?? false} className="h-5 w-5 accent-agua" /> Empresas (cotizador y cotizaciones)</label>
          <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" name="ventaDomicilio" defaultChecked={producto?.ventaDomicilio ?? false} className="h-5 w-5 accent-agua" /> Domicilio (web, vendedores y Mauricio)</label>
        </div>
      </section>

      <section className="rounded-xl border border-celeste-borde bg-white p-5" aria-labelledby="t-precios">
        <h2 id="t-precios" className="text-xl font-bold">Precios</h2>
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          <div>
            <label className="text-sm font-semibold">Empresas: precio NETO, sin IVA
              <input name="precioNeto" inputMode="numeric" defaultValue={producto?.precioNeto ?? ""} onChange={(e) => setNeto(entero(e.target.value))} placeholder="Sin precio" className="campo mt-1" />
            </label>
            <p className="mt-1 text-xs text-marino-suave">{neto !== null && Number.isFinite(neto) && neto >= 0 ? `Al cotizar se agrega el IVA (${pct} %): ${clp(finalDesdeNeto(neto, tasaIva))} con IVA.` : "Obligatorio para ofrecerlo a empresas."}</p>
            <label className="mt-2 flex items-center gap-2 text-sm"><input type="checkbox" name="esPrecioDemo" defaultChecked={producto?.esPrecioDemo ?? false} className="h-4 w-4 accent-agua" /> Precio de demostración (no se puede emitir una cotización con él)</label>
          </div>
          <div>
            <label className="text-sm font-semibold">Domicilio: precio FINAL, IVA incluido
              <input name="precioDomicilio" inputMode="numeric" defaultValue={producto?.precioDomicilio ?? ""} onChange={(e) => setFinal(entero(e.target.value))} placeholder="Sin precio (por confirmar)" className="campo mt-1" />
            </label>
            <p className="mt-1 text-xs text-marino-suave">{final !== null && Number.isFinite(final) && final >= 0 ? `Es lo que paga el cliente. Neto equivalente: ${clp(netoDesdeFinal(final, tasaIva))} + IVA.` : "Sin precio, aparece como “precio por confirmar” y no se puede pedir."}</p>
          </div>
        </div>
        <p className="mt-4 text-xs text-marino-suave">Los descuentos, el despacho, el IVA y las comisiones se calculan con las reglas vigentes. Un cambio de precio no modifica pedidos, cotizaciones emitidas ni comisiones ya registradas.</p>
      </section>

      <section className="rounded-xl border border-celeste-borde bg-white p-5" aria-labelledby="t-operacion">
        <h2 id="t-operacion" className="text-xl font-bold">Envases, reparto y stock</h2>
        <label className="mt-3 flex items-center gap-2 text-sm font-semibold">
          <input type="checkbox" checked={retornable} onChange={(e) => setRetornable(e.target.checked)} className="h-5 w-5 accent-agua" /> Envase retornable
        </label>
        <p className="mt-1 text-xs text-marino-suave">El cliente entrega un envase vacío por cada unidad o compra el envase nuevo. Sin precio de envase nuevo, el recambio es obligatorio.</p>
        {retornable && (
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            <label className="text-sm font-semibold">Empresas: envase nuevo NETO
              <input name="precioEnvaseNeto" inputMode="numeric" defaultValue={producto?.precioEnvaseNeto ?? ""} placeholder="No se vende" className="campo mt-1" />
            </label>
            <label className="text-sm font-semibold">Domicilio: envase nuevo FINAL (IVA incl.)
              <input name="precioEnvaseDomicilio" inputMode="numeric" defaultValue={producto?.precioEnvaseDomicilio ?? ""} placeholder="No se vende" className="campo mt-1" />
            </label>
          </div>
        )}
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          <label className="text-sm font-semibold">Unidades de carga
            <input name="unidadesCarga" inputMode="decimal" required defaultValue={(producto?.unidadesCarga ?? 1).toLocaleString("es-CL", { maximumFractionDigits: 2 })} className="campo mt-1" />
            <span className="mt-1 block text-xs font-normal text-marino-suave">Espacio en el vehículo (1 = un bidón de 20 L).</span>
          </label>
          <label className="text-sm font-semibold">Orden en el catálogo
            <input name="orden" inputMode="numeric" defaultValue={producto?.orden ?? ""} placeholder="Al final" className="campo mt-1" />
          </label>
          <div>
            <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={controlaStock} onChange={(e) => setControlaStock(e.target.checked)} className="h-5 w-5 accent-agua" /> Controlar stock</label>
            {controlaStock && (
              <label className="mt-2 block text-sm font-semibold">Stock disponible
                <input name="stockDisponible" inputMode="numeric" defaultValue={producto?.stockDisponible ?? 0} className="campo mt-1" />
              </label>
            )}
            <span className="mt-1 block text-xs text-marino-suave">Se ajusta a mano: el sistema no vende más de lo disponible, pero no lo descuenta solo.</span>
          </div>
        </div>
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <button className="boton boton-primario" disabled={ocupado}>{ocupado ? "Guardando…" : nuevo ? "Crear producto" : "Guardar cambios"}</button>
        {conflicto && <button type="button" className="boton boton-secundario" onClick={() => window.location.reload()}>Recargar valores actuales</button>}
      </div>
      {error && <p role="alert" className="rounded-lg bg-error-fondo px-3 py-2 text-sm text-error">{error}</p>}
      {aviso && <p role="status" className="rounded-lg bg-celeste px-3 py-2 text-sm">{aviso}</p>}
    </form>
  );
}
