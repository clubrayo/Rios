import Link from "next/link";
import { paginaPropietario } from "@/lib/auth/servidor";
import { listarCotizaciones, listarSolicitudes, listarVinculos } from "@/lib/portal/repo";
import { contarPendientes, cotizacionesPorProgramar, pedidosFechaNoOperativa } from "@/lib/domicilio/gestion";
import { Buscador } from "@/components/portal/FilaCliente";
import { TablaCotizaciones } from "@/components/portal/TablaCotizaciones";
import { Titulo } from "@/components/portal/ui";

export default async function InicioPortal() {
  const a = await paginaPropietario("/portal");
  if ("noConfigurado" in a) return null;
  await a.supabase.rpc("marcar_cotizaciones_vencidas");
  const [recientes, solicitudes, vinculos, pedidos, noOperativos, porProgramar] = await Promise.all([
    listarCotizaciones(a.supabase, { limite: 200 }),
    listarSolicitudes(a.supabase, "pendiente"),
    listarVinculos(a.supabase),
    contarPendientes(a.supabase),
    pedidosFechaNoOperativa(a.supabase),
    cotizacionesPorProgramar(a.supabase),
  ]);
  const cuenta = (e: string) => recientes.filter((c) => c.estado === e).length;
  const indicadores = [
    { texto: "Pedidos por confirmar", n: pedidos.porConfirmar, href: "/portal/pedidos?estado=SOLICITADO&confirmacion=pendiente" },
    { texto: "Comprobantes por revisar", n: pedidos.enRevision, href: "/portal/pedidos?estado=SOLICITADO&pago=en_revision" },
    ...(porProgramar.length ? [{ texto: "Cotizaciones aceptadas por programar", n: porProgramar.length, href: "/portal/pedidos#empresas-por-programar" }] : []),
    ...(noOperativos.length ? [{ texto: "Pedidos en días sin reparto (revisar)", n: noOperativos.length, href: "/portal/pedidos#fechas-no-operativas" }] : []),
    { texto: "Borradores", n: cuenta("borrador"), href: "/portal/cotizaciones?estado=borrador" },
    { texto: "Emitidas sin enviar", n: cuenta("emitida"), href: "/portal/cotizaciones?estado=emitida" },
    { texto: "Enviadas sin respuesta", n: cuenta("enviada"), href: "/portal/cotizaciones?estado=enviada" },
    { texto: "Solicitudes web y vínculos", n: solicitudes.length + vinculos.length, href: "/portal/solicitudes" },
  ];
  return (
    <>
      <Titulo accion={<span className="flex flex-wrap gap-2"><Link href="/portal/reparto" className="boton boton-secundario">Reparto de hoy</Link><Link href="/portal/clientes/nuevo" className="boton boton-primario">Nuevo contacto</Link></span>}>Hola, Mauricio</Titulo>
      <Buscador q="" />
      <ul className="mt-8 grid grid-cols-2 gap-3 lg:grid-cols-3">
        {indicadores.map((i) => (
          <li key={i.texto}>
            <Link href={i.href} className="block rounded-xl border border-celeste-borde bg-white p-4 hover:border-agua">
              <span className="font-display text-3xl font-bold tabular-nums">{i.n}</span>
              <span className="block text-sm text-marino-suave">{i.texto}</span>
            </Link>
          </li>
        ))}
      </ul>
      <section className="mt-10" aria-labelledby="recientes">
        <h2 id="recientes" className="mb-3 text-2xl font-bold">Últimas cotizaciones</h2>
        <TablaCotizaciones filas={recientes.slice(0, 10)} />
      </section>
    </>
  );
}
