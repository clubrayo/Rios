import type { Metadata } from "next";
import { obtenerFuente } from "@/lib/datos/fuente";
import { catalogoPublico } from "@/lib/datos/publico";
import { Cotizador } from "@/components/cotizador/Cotizador";

export const metadata: Metadata = { title: "Cotizar", description: "Calcula el total con IVA de tu pedido de agua purificada." };

export default async function Cotizar({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const fuente = obtenerFuente();
  const [{ productos, comunas }, empresa, params] = await Promise.all([catalogoPublico(fuente), fuente.empresa(), searchParams]);

  // Prellenado desde enlaces internos (?bid-20=10&comuna=Santiago). Valores inválidos se ignoran.
  const cantidades: Record<string, number> = {};
  for (const p of productos) {
    const v = Number(params[p.id]);
    if (Number.isInteger(v) && v > 0 && v <= 10_000) cantidades[p.id] = v;
  }
  const comunaParam = typeof params.comuna === "string" ? params.comuna : "";
  const comuna = comunas.includes(comunaParam) ? comunaParam : "";

  return (
    <div className="contenedor py-12">
      <h1 className="text-4xl font-bold sm:text-5xl">Cotiza tu pedido</h1>
      <p className="mt-3 max-w-2xl text-lg text-marino-suave">
        El total lo calcula nuestro sistema con los precios y condiciones vigentes. Despacho sin costo en las comunas que atendemos.
      </p>
      <div className="mt-10">
        <Cotizador productos={productos} comunas={comunas} whatsapp={empresa.whatsapp} inicial={{ cantidades, comuna }} />
      </div>
    </div>
  );
}
