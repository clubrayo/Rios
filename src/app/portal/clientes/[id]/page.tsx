import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { paginaPropietario } from "@/lib/auth/servidor";
import { UUID } from "@/lib/portal/api";
import { cargarCatalogo, cuentasVinculadas, ErrorDatos, listarCotizaciones, obtenerDestinatario } from "@/lib/portal/repo";
import { ETIQUETA_CANAL } from "@/lib/portal/contactos";
import { nombreDestinatario } from "@/lib/cotizacion-formal/faltantes";
import { telefonoWhatsApp } from "@/lib/chile/telefono";
import { formatearRut } from "@/lib/chile/rut";
import { FormularioContacto } from "@/components/portal/FormularioContacto";
import { BotonNuevaCotizacion, VincularCuenta } from "@/components/portal/AccionesCliente";
import { TablaCotizaciones } from "@/components/portal/TablaCotizaciones";
import { Etiqueta, fechaHora, Titulo } from "@/components/portal/ui";

export const metadata: Metadata = { title: "Cliente" };

export default async function FichaCliente({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const a = await paginaPropietario(`/portal/clientes/${id}`);
  if ("noConfigurado" in a) return null;
  if (!UUID.test(id)) notFound();
  const d = await obtenerDestinatario(a.supabase, id).catch((e) => {
    if (e instanceof ErrorDatos && e.estado === 404) notFound();
    throw e;
  });
  const [cotizaciones, cuentas, { coberturas }] = await Promise.all([
    listarCotizaciones(a.supabase, { empresaId: id }),
    cuentasVinculadas(a.supabase, id),
    cargarCatalogo(a.supabase),
  ]);
  const comunas = coberturas.filter((c) => c.activa).map((c) => c.comuna).sort((x, y) => x.localeCompare(y, "es"));
  const faltan = [
    !d.correo && "correo (para enviar por correo)",
    !telefonoWhatsApp(d.telefono) && "móvil (para WhatsApp)",
    d.tipo === "empresa" && !d.rut && "RUT",
    d.tipo === "empresa" && !d.razon_social && "razón social",
    !d.comuna && "comuna de despacho",
  ].filter(Boolean) as string[];

  return (
    <>
      <Titulo accion={<BotonNuevaCotizacion empresaId={d.id} />}>{nombreDestinatario(d)}</Titulo>
      <div className="-mt-3 mb-6 flex flex-wrap items-center gap-2 text-sm">
        {cuentas.length ? <Etiqueta tono="verde">Cliente enrolado</Etiqueta> : <Etiqueta>Contacto no enrolado</Etiqueta>}
        <Etiqueta>Origen: {ETIQUETA_CANAL[d.canal_origen]}</Etiqueta>
        {d.rut && <span className="tabular-nums text-marino-suave">RUT {formatearRut(d.rut)}</span>}
        <span className="text-marino-suave">Creado el {fechaHora(d.creado_en)}</span>
      </div>
      {faltan.length > 0 && (
        <p role="note" className="mb-6 rounded-lg bg-aviso px-4 py-3 text-sm text-aviso-texto">
          <strong>Datos incompletos:</strong> falta {faltan.join(", ")}. Puedes cotizar igual; el PDF mostrará solo lo que tengas.
        </p>
      )}

      <section aria-labelledby="hist" className="mb-10">
        <h2 id="hist" className="mb-3 text-2xl font-bold">Historial de cotizaciones</h2>
        <TablaCotizaciones filas={cotizaciones} conCliente={false} />
      </section>

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <section aria-labelledby="datos" className="rounded-xl border border-celeste-borde bg-white p-5 sm:p-6">
          <h2 id="datos" className="mb-4 text-2xl font-bold">Datos</h2>
          <FormularioContacto id={d.id} comunas={comunas} inicial={{
            tipo: d.tipo, razon_social: d.razon_social ?? "", nombre_fantasia: d.nombre_fantasia ?? "", nombre_contacto: d.nombre_contacto ?? "",
            rut: d.rut ? formatearRut(d.rut) ?? d.rut : "", giro: d.giro ?? "", correo: d.correo ?? "", telefono: d.telefono ?? "",
            direccion: d.direccion ?? "", comuna: d.comuna ?? "",
          }} />
        </section>
        <aside className="space-y-4">
          <div className="rounded-xl border border-celeste-borde bg-white p-5">
            <h2 className="text-xl font-bold">Cuenta web</h2>
            {cuentas.length ? (
              <p className="mt-2 text-sm">Tiene {cuentas.length} cuenta(s) vinculada(s). Puede solicitar cotizaciones desde la web.</p>
            ) : (
              <>
                <p className="mt-2 mb-3 text-sm text-marino-suave">Si este contacto se registró en la web con otro RUT o sin completar sus datos, vincula su cuenta aquí. Se conserva su historial.</p>
                <VincularCuenta empresaId={d.id} />
              </>
            )}
          </div>
        </aside>
      </div>
    </>
  );
}
