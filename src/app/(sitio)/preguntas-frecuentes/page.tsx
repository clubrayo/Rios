import type { Metadata } from "next";
import { obtenerFuente } from "@/lib/datos/fuente";
import { conMayuscula, textoDiasSinReparto, textoHorarioEntrega } from "@/lib/datos/horario-publico";
import { datosPaginaDomicilio } from "@/lib/domicilio/servicio";

export const metadata: Metadata = { title: "Preguntas frecuentes" };

export default async function Preguntas() {
  const fuente = obtenerFuente();
  const [reglas, coberturas, hogar] = await Promise.all([fuente.reglas(), fuente.coberturas(), datosPaginaDomicilio().catch(() => null)]);
  const minimoHogar = hogar?.config.unidadesMinimas ?? 0;
  const comunas = coberturas.filter((c) => c.activa).map((c) => c.comuna).sort((a, b) => a.localeCompare(b, "es"));
  // Solo respuestas respaldadas por información entregada por la empresa.
  const preguntas = [
    { p: "¿A qué comunas despachan?", r: `A ${comunas.length} comunas de la Región Metropolitana, sin costo de despacho: ${comunas.join(", ")}.` },
    { p: "¿Con cuánta anticipación debo pedir?", r: `Con al menos ${reglas.anticipacionHoras} horas de anticipación.` },
    { p: "¿En qué horario entregan?", r: `${conMayuscula(textoHorarioEntrega(reglas))}. ${textoDiasSinReparto(reglas.horarioEntrega)} Si pides fuera de ese horario, tu pedido se atiende el siguiente día hábil.` },
    { p: "¿Los precios incluyen IVA?", r: `Para empresas, los precios publicados son netos y al cotizar se agrega el IVA de ${Math.round(reglas.tasaIva * 100)} %. Los pedidos a domicilio se cobran con IVA incluido.` },
    { p: "¿Los bidones son retornables?", r: "Sí. Por cada bidón entregas un envase vacío. Si no tienes envase para cambiar, se cobra un envase nuevo. No se cobra garantía por el envase." },
    { p: "¿Hay pedido mínimo?", r: [reglas.pedidoMinimoUnidades > 0 ? `Para empresas, ${reglas.pedidoMinimoUnidades} bidones` : null, minimoHogar > 0 ? `a domicilio, ${minimoHogar} bidones` : null].filter(Boolean).join("; ").replace(/^./, (c) => c.toUpperCase()) + ", de cualquier formato." },
    { p: "¿Cómo puedo pagar?", r: "Por transferencia bancaria o en efectivo." },
    { p: "¿Pueden facturar a 30 días?", r: `Sí, para empresas con crédito aprobado por Ríos de Manantiales. La factura se paga a ${reglas.plazoCreditoDias} días.` },
    { p: "¿Cuánto dura una cotización?", r: `${reglas.vigenciaDias} días desde su emisión.` },
    { p: "¿Tienen stock disponible?", r: "Sí, mantenemos stock permanente." },
    { p: "¿Puedo recibir agua todas las semanas o todos los meses?", r: "Sí. Al cotizar indica si necesitas suministro semanal, quincenal o mensual, y coordinamos las entregas contigo." },
    { p: "¿Qué formatos venden?", r: "Bidones de 20 y 10 litros, dispensadores de sobremesa, dispensadores de pedestal con compresor o termo ventilador, y dispensadores portátiles con carga USB." },
  ];
  return (
    <div className="contenedor max-w-3xl py-12">
      <h1 className="text-4xl font-bold sm:text-5xl">Preguntas frecuentes</h1>
      <div className="mt-10 divide-y divide-celeste-borde border-y border-celeste-borde">
        {preguntas.map((q) => (
          <details key={q.p} className="group py-1">
            <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-4 py-3 text-lg font-semibold [&::-webkit-details-marker]:hidden">
              {q.p}
              <span aria-hidden="true" className="text-2xl text-agua transition-transform group-open:rotate-45">+</span>
            </summary>
            <p className="pb-4 text-marino-suave">{q.r}</p>
          </details>
        ))}
      </div>
    </div>
  );
}
