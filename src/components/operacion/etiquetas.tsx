import { ETIQUETA_ESTADO, ETIQUETA_PAGO, type EstadoPedido, type PagoEstado } from "@/lib/domicilio/tipos";
import { ETIQUETA_PARADA, ETIQUETA_RUTA, type EstadoParada, type EstadoRuta } from "@/lib/reparto/manifiesto";

const TONOS = {
  gris: "bg-slate-100 text-slate-700 ring-slate-300",
  azul: "bg-sky-50 text-sky-800 ring-sky-300",
  verde: "bg-green-50 text-green-800 ring-green-300",
  ambar: "bg-amber-50 text-amber-800 ring-amber-300",
  rojo: "bg-red-50 text-red-800 ring-red-300",
  indigo: "bg-indigo-50 text-indigo-800 ring-indigo-300",
} as const;
export type Tono = keyof typeof TONOS;

export function Chip({ tono = "gris", children }: { tono?: Tono; children: React.ReactNode }) {
  return <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap ring-1 ring-inset ${TONOS[tono]}`}>{children}</span>;
}

const TONO_ESTADO: Record<EstadoPedido, Tono> = { SOLICITADO: "azul", ENTREGADO: "verde", ANULADO: "gris", CAMBIO_DE_FECHA: "ambar", NO_ENTREGADO: "rojo" };
const TONO_PAGO: Record<PagoEstado, Tono> = { pendiente: "gris", en_revision: "ambar", pagado: "verde", rechazado: "rojo" };
const TONO_PARADA: Record<EstadoParada, Tono> = { pendiente: "azul", entregado: "verde", no_entregado: "rojo", cambio_fecha: "ambar", retirada: "gris" };
const TONO_RUTA: Record<EstadoRuta, Tono> = { planificada: "azul", en_reparto: "indigo", cerrada: "verde", anulada: "gris" };

export const ChipEstado = ({ e }: { e: EstadoPedido }) => <Chip tono={TONO_ESTADO[e]}>{ETIQUETA_ESTADO[e]}</Chip>;
export const ChipPago = ({ e }: { e: PagoEstado }) => <Chip tono={TONO_PAGO[e]}>{ETIQUETA_PAGO[e]}</Chip>;
export const ChipConfirmacion = ({ c }: { c: "pendiente" | "confirmado" }) =>
  c === "confirmado" ? <Chip tono="verde">Confirmado</Chip> : <Chip tono="ambar">Por confirmar</Chip>;
export const ChipParada = ({ e }: { e: EstadoParada }) => <Chip tono={TONO_PARADA[e]}>{ETIQUETA_PARADA[e]}</Chip>;
export const ChipRuta = ({ e }: { e: EstadoRuta }) => <Chip tono={TONO_RUTA[e]}>{ETIQUETA_RUTA[e]}</Chip>;
