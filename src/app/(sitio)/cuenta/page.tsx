import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { contextoSesion } from "@/lib/auth/servidor";
import { obtenerFuente } from "@/lib/datos/fuente";
import { catalogoPublico } from "@/lib/datos/publico";
import { formatearRut } from "@/lib/chile/rut";
import { FormularioEmpresa } from "@/components/cuenta/FormularioEmpresa";
import { BotonSalir } from "@/components/cuenta/BotonSalir";

// Depende de la sesión de cada visitante: nunca se genera como página estática.
export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Mi cuenta" };

const ESTADO_SOLICITUD: Record<string, string> = {
  pendiente: "Recibida",
  en_proceso: "En preparación",
  atendida: "Cotización emitida",
  descartada: "Cerrada",
};

export default async function Cuenta() {
  const ctx = await contextoSesion();
  if (!ctx.supabase) {
    return <div className="contenedor max-w-2xl py-14"><h1 className="text-4xl font-bold">Mi cuenta</h1><p className="mt-4 rounded-lg bg-aviso px-4 py-3 text-aviso-texto">Las cuentas aún no están habilitadas: falta conectar la base de datos.</p></div>;
  }
  if (!ctx.usuario) redirect("/ingresar?siguiente=/cuenta");
  if (ctx.esPropietario) redirect("/portal");
  const sb = ctx.supabase;

  const [{ data: empresas }, { data: vinculos }, { data: solicitudes }] = await Promise.all([
    sb.from("empresas").select("id,tipo,rut,razon_social,nombre_contacto,correo,telefono,direccion,comuna").limit(1),
    sb.from("solicitudes_vinculo").select("id,estado,creado_en").order("creado_en", { ascending: false }).limit(1),
    sb.from("solicitudes_cotizacion").select("id,estado,creado_en,datos").order("creado_en", { ascending: false }).limit(20),
  ]);
  const empresa = empresas?.[0];
  const vinculo = vinculos?.[0];
  const nombre = (ctx.usuario.user_metadata?.nombre as string | undefined) ?? ctx.usuario.email;

  return (
    <div className="contenedor max-w-3xl py-14">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-4xl font-bold">Mi cuenta</h1>
          <p className="mt-1 text-marino-suave">{nombre}</p>
        </div>
        <BotonSalir />
      </div>

      {!empresa && vinculo?.estado === "pendiente" && (
        <div role="status" className="mt-8 rounded-xl bg-celeste p-5">
          <p className="font-display text-xl font-bold">Tu registro está en revisión</p>
          <p className="mt-2">Ese RUT ya estaba registrado con nosotros. Un ejecutivo validará tu cuenta y te avisará. Mientras tanto, puedes usar el cotizador o escribirnos por WhatsApp.</p>
        </div>
      )}
      {!empresa && vinculo?.estado === "rechazada" && (
        <p role="alert" className="mt-8 rounded-xl bg-error-fondo p-5 text-error">No pudimos validar tu cuenta con ese RUT. Escríbenos para revisarlo.</p>
      )}
      {!empresa && !vinculo && (
        <section className="mt-8" aria-labelledby="datos">
          <h2 id="datos" className="text-2xl font-bold">Datos para tus cotizaciones</h2>
          <p className="mt-1 mb-6 text-marino-suave">Los usamos para preparar cotizaciones y facturas. Si ya nos compraste antes, usa el mismo RUT.</p>
          <FormularioEmpresa comunas={(await catalogoPublico(obtenerFuente())).comunas} />
        </section>
      )}

      {empresa && (
        <>
          <section className="mt-8 rounded-xl border border-celeste-borde p-5" aria-labelledby="empresa">
            <h2 id="empresa" className="text-2xl font-bold">{empresa.razon_social ?? empresa.nombre_contacto}</h2>
            <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
              {empresa.rut && <div><dt className="text-marino-suave">RUT</dt><dd>{formatearRut(empresa.rut)}</dd></div>}
              {empresa.correo && <div><dt className="text-marino-suave">Correo</dt><dd>{empresa.correo}</dd></div>}
              {empresa.telefono && <div><dt className="text-marino-suave">Teléfono</dt><dd>{empresa.telefono}</dd></div>}
              {(empresa.direccion || empresa.comuna) && <div><dt className="text-marino-suave">Despacho</dt><dd>{[empresa.direccion, empresa.comuna].filter(Boolean).join(", ")}</dd></div>}
            </dl>
            <p className="mt-4 text-sm text-marino-suave">Para cambiar estos datos, escríbenos.</p>
          </section>

          <section className="mt-10" aria-labelledby="solicitudes">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <h2 id="solicitudes" className="text-2xl font-bold">Solicitudes de cotización</h2>
              <Link href="/cotizar" className="boton boton-primario">Solicitar cotización</Link>
            </div>
            {solicitudes && solicitudes.length > 0 ? (
              <ul className="mt-4 divide-y divide-celeste-borde border-y border-celeste-borde">
                {solicitudes.map((s) => (
                  <li key={s.id} className="flex justify-between gap-4 py-3 text-sm">
                    <span>{new Date(s.creado_en).toLocaleDateString("es-CL", { timeZone: "America/Santiago" })} · {((s.datos as { lineas?: unknown[] }).lineas ?? []).length} producto(s)</span>
                    <span className="font-semibold">{ESTADO_SOLICITUD[s.estado] ?? s.estado}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-4 text-marino-suave">Aún no has solicitado cotizaciones. Arma tu pedido en el cotizador y presiona “Solicitar cotización formal”.</p>
            )}
            <p className="mt-4 text-sm text-marino-suave">Te enviaremos la cotización formal en PDF por correo o WhatsApp.</p>
          </section>
        </>
      )}
    </div>
  );
}
