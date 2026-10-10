import type { Metadata } from "next";
import { paginaPropietario } from "@/lib/auth/servidor";
import { cargarEmisor, leerConfigCotizacion } from "@/lib/portal/repo";
import { proveedorCorreoConfigurado } from "@/lib/correo/proveedor";
import { formatearRut } from "@/lib/chile/rut";
import { telefonoChile } from "@/lib/formato";
import { FormularioConfiguracion } from "@/components/portal/FormularioConfiguracion";
import { Etiqueta, Titulo } from "@/components/portal/ui";

export const metadata: Metadata = { title: "Configuración" };

export default async function Configuracion() {
  const a = await paginaPropietario("/portal/configuracion");
  if ("noConfigurado" in a) return null;
  const [emisor, conf] = await Promise.all([cargarEmisor(a.supabase), leerConfigCotizacion(a.supabase)]);
  const correo = proveedorCorreoConfigurado();
  return (
    <div className="max-w-3xl">
      <Titulo>Configuración</Titulo>
      <section className="mb-6 rounded-xl border border-celeste-borde bg-white p-5" aria-labelledby="emisor">
        <h2 id="emisor" className="text-xl font-bold">Datos de la empresa en el PDF</h2>
        <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
          <div><dt className="text-marino-suave">Razón social</dt><dd>{emisor.razonSocial}</dd></div>
          <div><dt className="text-marino-suave">RUT</dt><dd>{formatearRut(emisor.rut)}</dd></div>
          <div><dt className="text-marino-suave">Giro</dt><dd>{emisor.giro}</dd></div>
          <div><dt className="text-marino-suave">Dirección</dt><dd>{emisor.direccion}</dd></div>
          <div><dt className="text-marino-suave">Teléfono</dt><dd>{telefonoChile(emisor.telefono)}</dd></div>
          <div><dt className="text-marino-suave">Correo</dt><dd>{emisor.correos.join(", ")}</dd></div>
        </dl>
        <p className="mt-3 text-sm text-marino-suave">Estos datos se editan en la tabla <code>configuracion</code> de la base de datos (el panel administrativo llegará en una etapa posterior).</p>
      </section>
      <section className="mb-6 rounded-xl border border-celeste-borde bg-white p-5" aria-labelledby="correo">
        <h2 id="correo" className="text-xl font-bold">Envío por correo</h2>
        <p className="mt-2 text-sm">{correo ? <><Etiqueta tono="verde">Configurado</Etiqueta> Proveedor {correo.nombre}, remitente {correo.remitente}.</> : <><Etiqueta tono="ambar">No configurado</Etiqueta> Descarga el PDF y envíalo desde tu correo. Para activarlo, ver docs/PORTAL.md.</>}</p>
      </section>
      <FormularioConfiguracion inicial={conf} />
    </div>
  );
}
