"use client";

import { Mensajes, useAccion } from "@/components/operacion/useAccion";
import type { VendedorVista } from "@/lib/ventas/repo";

/**
 * Habilitación de vendedores (solo Mauricio). No crea cuentas ni contraseñas: la persona
 * se registra en el sitio con su correo y lo confirma; aquí se vincula. Si la cuenta ya
 * existe, se vincula de inmediato sin duplicarla.
 */
export function GestionVendedores({ vendedores }: { vendedores: VendedorVista[] }) {
  const { ejecutar, ocupado, error, aviso, setAviso } = useAccion();
  async function accion(id: string, a: "vincular" | "activar" | "desactivar", nombre: string) {
    const r = await ejecutar<{ mensaje?: string }>(`/api/portal/vendedores/${id}`, { accion: a });
    if (r) setAviso(r.mensaje ?? `${nombre}: ${a === "activar" ? "activado" : a === "desactivar" ? "desactivado" : "listo"}.`);
  }
  return (
    <section className="rounded-xl border border-celeste-borde bg-white p-5" aria-labelledby="vendedores">
      <h2 id="vendedores" className="text-xl font-bold">Vendedores</h2>
      <p className="mt-1 text-sm text-marino-suave">
        Para dar acceso: la persona crea su cuenta en <strong>/registro</strong> con su correo y lo confirma; luego la habilitas aquí (o pulsas <em>Vincular</em> si ya estaba en la lista).
        Registrarse no da el rol. Cada vendedor ve solo sus pedidos y comisiones. Desactivar le quita el acceso de inmediato y conserva su historial.
      </p>
      <ul className="mt-3 divide-y divide-celeste-borde">
        {vendedores.map((v) => (
          <li key={v.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div className="min-w-0">
              <p className="font-semibold">{v.nombre} {!v.activo && <span className="text-xs font-normal text-marino-suave">(desactivado)</span>}</p>
              <p className="text-sm text-marino-suave">{v.correo} · {v.vinculado ? "cuenta vinculada" : "pendiente: aún sin cuenta confirmada"}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              {!v.vinculado && <button type="button" className="boton boton-secundario" disabled={ocupado} onClick={() => accion(v.id, "vincular", v.nombre)}>Vincular</button>}
              {v.activo
                ? <button type="button" className="boton boton-secundario" disabled={ocupado} onClick={() => accion(v.id, "desactivar", v.nombre)}>Desactivar</button>
                : <button type="button" className="boton boton-secundario" disabled={ocupado} onClick={() => accion(v.id, "activar", v.nombre)}>Activar</button>}
            </div>
          </li>
        ))}
        {vendedores.length === 0 && <li className="py-3 text-sm text-marino-suave">Aún no hay vendedores habilitados.</li>}
      </ul>
      <form className="mt-4 grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]" onSubmit={async (e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const f = new FormData(form);
        const r = await ejecutar<{ mensaje?: string }>("/api/portal/vendedores", { nombre: String(f.get("nombre") ?? "").trim(), correo: String(f.get("correo") ?? "").trim() });
        if (r) { form.reset(); setAviso(r.mensaje ?? "Vendedor habilitado."); }
      }}>
        <label className="text-xs font-semibold">Nombre<input name="nombre" required minLength={2} maxLength={120} className="campo mt-1" placeholder="Nombre y apellido" /></label>
        <label className="text-xs font-semibold">Correo de su cuenta<input name="correo" type="email" required maxLength={254} className="campo mt-1" placeholder="correo@ejemplo.cl" /></label>
        <button className="boton boton-primario" disabled={ocupado}>Habilitar</button>
      </form>
      <Mensajes error={error} aviso={aviso} />
    </section>
  );
}

const BASES: { valor: string; texto: string }[] = [
  { valor: "neto_total", texto: "Total sin IVA (productos, envases y despacho)" },
  { valor: "neto_productos", texto: "Solo productos sin IVA (sin envases ni despacho)" },
  { valor: "total", texto: "Total con IVA" },
];

/** Tasa y base de la comisión. Un cambio aplica a pedidos nuevos; los cargados conservan su cálculo. */
export function ConfigComision({ tasa, base, baseConfirmada, nota }: { tasa: number; base: string; baseConfirmada: boolean; nota: string | null }) {
  const { ejecutar, ocupado, error, aviso, setAviso } = useAccion();
  return (
    <section className="rounded-xl border border-celeste-borde bg-white p-5" aria-labelledby="regla-comision">
      <h2 id="regla-comision" className="text-xl font-bold">Regla de comisión</h2>
      <p className="mt-1 text-sm text-marino-suave">
        Estimada al cargar el pedido; ganada cuando está entregado y pagado en su totalidad; un pedido anulado no suma. Los pedidos web o ingresados por ti no generan comisión.
        Cambiar la tasa o la base aplica solo a pedidos nuevos.
      </p>
      <form className="mt-3 grid items-end gap-3 sm:grid-cols-[8rem_1fr_auto]" onSubmit={async (e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const ok = await ejecutar("/api/portal/comisiones", {
          porcentaje: Number(String(f.get("porcentaje") ?? "").replace(",", ".")), base: f.get("base"),
          baseConfirmada: f.get("confirmada") === "on", nota: String(f.get("nota") ?? "").trim() || undefined,
        }, "PUT");
        if (ok) setAviso("Regla de comisión guardada.");
      }}>
        <label className="text-xs font-semibold">Porcentaje<input name="porcentaje" type="number" min={0} max={100} step="0.01" required defaultValue={Math.round(tasa * 10000) / 100} className="campo mt-1" /></label>
        <label className="text-xs font-semibold">Base de cálculo
          <select name="base" defaultValue={base} className="campo mt-1">{BASES.map((b) => <option key={b.valor} value={b.valor}>{b.texto}</option>)}</select>
        </label>
        <label className="flex items-center gap-1.5 pb-3 text-xs"><input type="checkbox" name="confirmada" defaultChecked={baseConfirmada} className="h-4 w-4 accent-agua" /> Base confirmada</label>
        <label className="text-xs font-semibold sm:col-span-3">Nota (decisión y fecha)<input name="nota" maxLength={500} defaultValue={nota ?? ""} className="campo mt-1" /></label>
        <div className="sm:col-span-3"><button className="boton boton-secundario" disabled={ocupado}>Guardar regla</button></div>
      </form>
      <Mensajes error={error} aviso={aviso} />
    </section>
  );
}
