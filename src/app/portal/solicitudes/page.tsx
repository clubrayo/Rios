import type { Metadata } from "next";
import Link from "next/link";
import { paginaPropietario } from "@/lib/auth/servidor";
import { listarSolicitudes, listarVinculos } from "@/lib/portal/repo";
import { formatearRut } from "@/lib/chile/rut";
import { BotonNuevaCotizacion } from "@/components/portal/AccionesCliente";
import { DescartarSolicitud, ResolverVinculo } from "@/components/portal/AccionesSolicitud";
import { fechaHora, Titulo } from "@/components/portal/ui";

export const metadata: Metadata = { title: "Solicitudes" };

export default async function Solicitudes() {
  const a = await paginaPropietario("/portal/solicitudes");
  if ("noConfigurado" in a) return null;
  const [pendientes, enProceso, vinculos] = await Promise.all([
    listarSolicitudes(a.supabase, "pendiente"),
    listarSolicitudes(a.supabase, "en_proceso"),
    listarVinculos(a.supabase),
  ]);
  const solicitudes = [...pendientes, ...enProceso];
  return (
    <>
      <Titulo>Solicitudes</Titulo>
      <section aria-labelledby="sol" className="mb-10">
        <h2 id="sol" className="mb-1 text-2xl font-bold">Cotizaciones pedidas desde la web</h2>
        <p className="mb-4 text-sm text-marino-suave">Clientes enrolados que armaron un pedido en el cotizador. Crea el borrador, ajusta precios y emítelo.</p>
        {solicitudes.length === 0 ? <p className="rounded-xl border border-dashed border-celeste-borde bg-white p-6 text-marino-suave">No hay solicitudes pendientes.</p> : (
          <ul className="space-y-3">
            {solicitudes.map((s) => {
              const d = s.datos as { comuna?: string; lineas?: { productoId: string; cantidad: number }[]; frecuencia?: string };
              return (
                <li key={s.id} className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-celeste-borde bg-white p-4">
                  <div className="text-sm">
                    <Link href={`/portal/clientes/${s.empresa_id}`} className="font-semibold text-agua hover:underline">{s.empresas?.razon_social ?? s.empresas?.nombre_contacto}</Link>
                    {s.empresas?.rut && <span className="ml-2 tabular-nums text-marino-suave">{formatearRut(s.empresas.rut)}</span>}
                    <p className="mt-1">{(d.lineas ?? []).map((l) => `${l.cantidad} × ${l.productoId.toUpperCase()}`).join(", ")} · {d.comuna} · {d.frecuencia}</p>
                    {s.comentario && <p className="mt-1 text-marino-suave">“{s.comentario}”</p>}
                    <p className="mt-1 text-xs text-marino-suave">{fechaHora(s.creado_en)}{s.estado === "en_proceso" && " · borrador creado"}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {s.estado === "pendiente" ? <BotonNuevaCotizacion empresaId={s.empresa_id} solicitudId={s.id} texto="Crear borrador" /> : s.cotizacion_id && <Link className="boton boton-secundario" href={`/portal/cotizaciones/${s.cotizacion_id}`}>Ver cotización</Link>}
                    <DescartarSolicitud id={s.id} />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section aria-labelledby="vin">
        <h2 id="vin" className="mb-1 text-2xl font-bold">Cuentas que piden vincularse</h2>
        <p className="mb-4 text-sm text-marino-suave">Personas que se registraron en la web con el RUT de un cliente que ya existe. Aprueba solo si confirmas que pertenecen a esa empresa. Aprobar no da acceso al portal.</p>
        {vinculos.length === 0 ? <p className="rounded-xl border border-dashed border-celeste-borde bg-white p-6 text-marino-suave">No hay vínculos pendientes.</p> : (
          <ul className="space-y-3">
            {vinculos.map((v) => {
              const d = v.datos as { razon_social?: string; nombre_contacto?: string; correo?: string; telefono?: string };
              return (
                <li key={v.id} className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-celeste-borde bg-white p-4 text-sm">
                  <div>
                    <p>Quiere vincularse a <Link href={`/portal/clientes/${v.empresa_id}`} className="font-semibold text-agua hover:underline">{v.empresas?.razon_social ?? v.empresas?.nombre_contacto}</Link></p>
                    <p className="mt-1 text-marino-suave">Declaró: {[d.razon_social, d.nombre_contacto, d.correo, d.telefono].filter(Boolean).join(" · ")}</p>
                    <p className="mt-1 text-xs text-marino-suave">{fechaHora(v.creado_en)}</p>
                  </div>
                  <ResolverVinculo id={v.id} />
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </>
  );
}
