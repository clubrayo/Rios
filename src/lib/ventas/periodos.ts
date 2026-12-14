/**
 * Resúmenes de pedidos y comisiones por período (funciones puras, probadas en tests/ventas.test.ts).
 *
 * Reglas (zona America/Santiago; semanas de lunes a domingo):
 * - Pedidos cargados y comisión ESTIMADA: por la fecha de creación del pedido.
 *   La estimada excluye pedidos anulados.
 * - Comisión GANADA: por la fecha del movimiento que la reconoce (pedido entregado y
 *   pagado en su totalidad). Una reversa resta en la fecha en que ocurre, así un
 *   período ya informado no cambia y la diferencia queda visible donde se produjo.
 */
import { aLocal, diaSemanaDe, sumarDias, ZONA_CHILE } from "../chile/fecha";

export type Agrupacion = "dia" | "semana" | "mes" | "anio";
export const AGRUPACIONES: Record<Agrupacion, string> = { dia: "Diario", semana: "Semanal", mes: "Mensual", anio: "Anual" };

export type EstadoComision = "estimada" | "ganada" | "anulada";
export type TipoMovimiento = "estimada" | "ganada" | "reversa" | "anulada" | "reactivada";

export interface ComisionPedido {
  comisionId: string;
  pedidoId: string;
  numero: string;
  vendedorId: string;
  vendedorNombre: string;
  /** Instante de creación del pedido (ISO). */
  creadoEn: string;
  fechaProgramada: string;
  estadoPedido: string;
  total: number;
  tasa: number;
  baseTipo: string;
  baseMonto: number;
  monto: number;
  estado: EstadoComision;
  ganadaEn: string | null;
  anuladaEn: string | null;
  /** Quién ingresó el pedido (propietario = Mauricio lo atribuyó al vendedor). Opcional en pedidos anteriores. */
  ingresadoPor?: string | null;
}

export interface MovimientoComision {
  id: number;
  comisionId: string;
  numero: string;
  vendedorId: string;
  tipo: TipoMovimiento;
  /** +monto al ganarse, -monto en una reversa, 0 en el resto. */
  efectoGanada: number;
  motivo: string;
  creadoEn: string;
}

export interface FilaResumen {
  periodo: string; // fecha de inicio del período (YYYY-MM-DD)
  etiqueta: string;
  pedidos: number;
  anulados: number;
  montoPedidos: number; // total con IVA de los pedidos no anulados
  baseComision: number;
  estimada: number;
  ganada: number; // reconocida en el período (antes de reversas)
  reversas: number; // negativo
  ganadaNeta: number;
}

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const MESES_CORTOS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sept", "oct", "nov", "dic"];
const DIAS_CORTOS = ["lun", "mar", "mié", "jue", "vie", "sáb", "dom"];

/** Fecha de calendario en Chile de un instante. */
export function fechaLocal(iso: string, zona = ZONA_CHILE): string {
  return aLocal(new Date(iso), zona).fecha;
}

/** Inicio del período que contiene la fecha (las semanas empiezan el lunes). */
export function inicioPeriodo(fecha: string, a: Agrupacion): string {
  switch (a) {
    case "dia": return fecha;
    case "semana": return sumarDias(fecha, 1 - diaSemanaDe(fecha));
    case "mes": return `${fecha.slice(0, 7)}-01`;
    case "anio": return `${fecha.slice(0, 4)}-01-01`;
  }
}

export function finPeriodo(inicio: string, a: Agrupacion): string {
  switch (a) {
    case "dia": return inicio;
    case "semana": return sumarDias(inicio, 6);
    case "mes": {
      const [y, m] = inicio.split("-").map(Number) as [number, number];
      return sumarDias(m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`, -1);
    }
    case "anio": return `${inicio.slice(0, 4)}-12-31`;
  }
}

function corta(f: string) {
  const [, m, d] = f.split("-").map(Number) as [number, number, number];
  return `${d} ${MESES_CORTOS[m - 1]}`;
}

export function etiquetaPeriodo(inicio: string, a: Agrupacion): string {
  const [y, m, d] = inicio.split("-").map(Number) as [number, number, number];
  switch (a) {
    case "dia": return `${DIAS_CORTOS[diaSemanaDe(inicio) - 1]} ${d} ${MESES_CORTOS[m - 1]} ${y}`;
    case "semana": {
      const fin = finPeriodo(inicio, "semana");
      return `lun ${corta(inicio)} – dom ${corta(fin)} ${fin.slice(0, 4)}`;
    }
    case "mes": return `${MESES[m - 1]} ${y}`;
    case "anio": return String(y);
  }
}

/** Rango por defecto: el mes en curso hasta hoy (hora de Chile). */
export function rangoPorDefecto(ahora: Date, zona = ZONA_CHILE): { desde: string; hasta: string } {
  const hoy = aLocal(ahora, zona).fecha;
  return { desde: `${hoy.slice(0, 7)}-01`, hasta: hoy };
}

const enRango = (f: string, desde: string, hasta: string) => f >= desde && f <= hasta;

export interface Resumen {
  filas: FilaResumen[];
  total: Omit<FilaResumen, "periodo" | "etiqueta">;
  /** Pedidos cargados en el rango (por fecha de creación), más recientes primero. */
  pedidos: ComisionPedido[];
  /** Movimientos de comisión ganada (ganada y reversa) en el rango, más recientes primero. */
  movimientos: MovimientoComision[];
}

function vacia(periodo: string, a: Agrupacion): FilaResumen {
  return { periodo, etiqueta: etiquetaPeriodo(periodo, a), pedidos: 0, anulados: 0, montoPedidos: 0, baseComision: 0, estimada: 0, ganada: 0, reversas: 0, ganadaNeta: 0 };
}

export function resumir(
  comisiones: ComisionPedido[],
  movimientos: MovimientoComision[],
  o: { agrupacion: Agrupacion; desde: string; hasta: string; zona?: string },
): Resumen {
  const zona = o.zona ?? ZONA_CHILE;
  const filas = new Map<string, FilaResumen>();
  const fila = (fecha: string) => {
    const k = inicioPeriodo(fecha, o.agrupacion);
    let f = filas.get(k);
    if (!f) filas.set(k, (f = vacia(k, o.agrupacion)));
    return f;
  };

  const pedidos = comisiones.filter((c) => enRango(fechaLocal(c.creadoEn, zona), o.desde, o.hasta));
  for (const c of pedidos) {
    const f = fila(fechaLocal(c.creadoEn, zona));
    f.pedidos++;
    if (c.estado === "anulada") {
      f.anulados++;
      continue;
    }
    f.montoPedidos += c.total;
    f.baseComision += c.baseMonto;
    f.estimada += c.monto;
  }

  const movs = movimientos.filter((m) => (m.tipo === "ganada" || m.tipo === "reversa") && enRango(fechaLocal(m.creadoEn, zona), o.desde, o.hasta));
  for (const m of movs) {
    const f = fila(fechaLocal(m.creadoEn, zona));
    if (m.efectoGanada >= 0) f.ganada += m.efectoGanada;
    else f.reversas += m.efectoGanada;
    f.ganadaNeta += m.efectoGanada;
  }

  const lista = [...filas.values()].sort((a, b) => b.periodo.localeCompare(a.periodo));
  const total = lista.reduce(
    (t, f) => ({
      pedidos: t.pedidos + f.pedidos, anulados: t.anulados + f.anulados, montoPedidos: t.montoPedidos + f.montoPedidos,
      baseComision: t.baseComision + f.baseComision, estimada: t.estimada + f.estimada, ganada: t.ganada + f.ganada,
      reversas: t.reversas + f.reversas, ganadaNeta: t.ganadaNeta + f.ganadaNeta,
    }),
    { pedidos: 0, anulados: 0, montoPedidos: 0, baseComision: 0, estimada: 0, ganada: 0, reversas: 0, ganadaNeta: 0 },
  );
  return {
    filas: lista,
    total,
    pedidos: [...pedidos].sort((a, b) => b.creadoEn.localeCompare(a.creadoEn)),
    movimientos: [...movs].sort((a, b) => b.creadoEn.localeCompare(a.creadoEn) || b.id - a.id),
  };
}

/** Totales por vendedor (vista de Mauricio sin filtro). */
export function porVendedor(comisiones: ComisionPedido[], movimientos: MovimientoComision[], o: { desde: string; hasta: string; zona?: string }) {
  const nombres = new Map<string, string>();
  for (const c of comisiones) nombres.set(c.vendedorId, c.vendedorNombre);
  return [...nombres.entries()]
    .map(([id, nombre]) => {
      const r = resumir(comisiones.filter((c) => c.vendedorId === id), movimientos.filter((m) => m.vendedorId === id), { agrupacion: "anio", ...o });
      return { vendedorId: id, nombre, ...r.total };
    })
    .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
}

export const ETIQUETA_COMISION: Record<EstadoComision, string> = { estimada: "Estimada", ganada: "Ganada", anulada: "Anulada" };
export const ETIQUETA_MOVIMIENTO: Record<TipoMovimiento, string> = {
  estimada: "Estimada al cargar", ganada: "Ganada", reversa: "Reversa", anulada: "Anulada", reactivada: "Reactivada",
};
export const ETIQUETA_BASE: Record<string, string> = {
  neto_total: "total sin IVA (productos, envases y despacho)",
  neto_productos: "productos sin IVA (sin envases ni despacho)",
  total: "total con IVA",
};
