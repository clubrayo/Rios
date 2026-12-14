import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { sumarDias } from "../chile/fecha";
import { traducirError } from "../portal/repo";
import type { ComisionPedido, EstadoComision, MovimientoComision, TipoMovimiento } from "./periodos";

function revisar<T>(r: { data: T | null; error: Parameters<typeof traducirError>[0] }): T {
  const e = traducirError(r.error);
  if (e) throw e;
  return r.data as T;
}

const uno = <T,>(x: T | T[] | null | undefined): T | null => (Array.isArray(x) ? (x[0] ?? null) : (x ?? null));

interface FilaComision {
  id: string;
  pedido_id: string;
  vendedor_id: string;
  tasa: number | string;
  base_tipo: string;
  base_monto: number;
  monto: number;
  estado: EstadoComision;
  pedido_creado_en: string;
  ganada_en: string | null;
  anulada_en: string | null;
  pedidos_domicilio: { numero: string; creado_en: string; fecha_programada: string; estado: string; total: number; ingresado_por: string | null } | { numero: string; creado_en: string; fecha_programada: string; estado: string; total: number; ingresado_por: string | null }[] | null;
  vendedores: { nombre: string } | { nombre: string }[] | null;
}

interface FilaMovimiento {
  id: number;
  comision_id: string;
  tipo: TipoMovimiento;
  efecto_ganada: number;
  motivo: string;
  creado_en: string;
  comisiones: { vendedor_id: string; pedidos_domicilio: { numero: string } | { numero: string }[] | null } | { vendedor_id: string; pedidos_domicilio: { numero: string } | { numero: string }[] | null }[] | null;
}

/**
 * Comisiones y movimientos visibles para la sesión (RLS: el vendedor solo recibe los suyos;
 * el propietario, todos). `vendedorId` filtra la vista de Mauricio. Se trae un margen de
 * un día a cada lado del rango porque el corte exacto se hace en hora de Chile.
 */
export async function datosComisiones(sb: SupabaseClient, o: { desde: string; hasta: string; vendedorId?: string }) {
  const desde = `${sumarDias(o.desde, -1)}T00:00:00Z`;
  const hasta = `${sumarDias(o.hasta, 2)}T00:00:00Z`;
  let qc = sb.from("comisiones")
    .select("id, pedido_id, vendedor_id, tasa, base_tipo, base_monto, monto, estado, pedido_creado_en, ganada_en, anulada_en, pedidos_domicilio(numero, creado_en, fecha_programada, estado, total, ingresado_por), vendedores(nombre)")
    .gte("pedido_creado_en", desde).lt("pedido_creado_en", hasta)
    .order("pedido_creado_en", { ascending: false }).limit(5000);
  let qm = sb.from("movimientos_comision")
    .select("id, comision_id, tipo, efecto_ganada, motivo, creado_en, comisiones!inner(vendedor_id, pedidos_domicilio(numero))")
    .in("tipo", ["ganada", "reversa"])
    .gte("creado_en", desde).lt("creado_en", hasta)
    .order("id", { ascending: false }).limit(5000);
  if (o.vendedorId) {
    qc = qc.eq("vendedor_id", o.vendedorId);
    qm = qm.eq("comisiones.vendedor_id", o.vendedorId);
  }
  const [c, m] = await Promise.all([qc, qm]);
  const comisiones: ComisionPedido[] = revisar<FilaComision[]>(c).map((f) => {
    const p = uno(f.pedidos_domicilio);
    return {
      comisionId: f.id,
      pedidoId: f.pedido_id,
      numero: p?.numero ?? "",
      vendedorId: f.vendedor_id,
      vendedorNombre: uno(f.vendedores)?.nombre ?? "",
      creadoEn: f.pedido_creado_en,
      fechaProgramada: p?.fecha_programada ?? "",
      estadoPedido: p?.estado ?? "",
      total: Number(p?.total ?? 0),
      tasa: Number(f.tasa),
      baseTipo: f.base_tipo,
      baseMonto: Number(f.base_monto),
      monto: Number(f.monto),
      estado: f.estado,
      ganadaEn: f.ganada_en,
      anuladaEn: f.anulada_en,
      ingresadoPor: p?.ingresado_por ?? null,
    };
  });
  const movimientos: MovimientoComision[] = revisar<FilaMovimiento[]>(m).map((f) => {
    const com = uno(f.comisiones);
    return {
      id: Number(f.id),
      comisionId: f.comision_id,
      numero: uno(com?.pedidos_domicilio)?.numero ?? "",
      vendedorId: com?.vendedor_id ?? "",
      tipo: f.tipo,
      efectoGanada: Number(f.efecto_ganada),
      motivo: f.motivo,
      creadoEn: f.creado_en,
    };
  });
  return { comisiones, movimientos };
}

export interface ConfigComisiones {
  tasa: number;
  base: string;
  baseConfirmada: boolean;
  nota: string | null;
}

export async function configComisiones(sb: SupabaseClient): Promise<ConfigComisiones | null> {
  const r = revisar<{ tasa: number | string; base: string; base_confirmada: boolean; nota: string | null } | null>(
    await sb.from("configuracion_comisiones").select("tasa, base, base_confirmada, nota").eq("id", 1).maybeSingle(),
  );
  return r ? { tasa: Number(r.tasa), base: r.base, baseConfirmada: r.base_confirmada, nota: r.nota } : null;
}

export interface VendedorVista {
  id: string;
  nombre: string;
  correo: string;
  activo: boolean;
  vinculado: boolean;
  vinculadoEn: string | null;
}

export async function listarVendedores(sb: SupabaseClient): Promise<VendedorVista[]> {
  const r = revisar<{ id: string; nombre: string; correo: string; activo: boolean; user_id: string | null; vinculado_en: string | null }[]>(
    await sb.from("vendedores").select("id, nombre, correo, activo, user_id, vinculado_en").order("activo", { ascending: false }).order("nombre"),
  );
  return (r ?? []).map((v) => ({ id: v.id, nombre: v.nombre, correo: v.correo, activo: v.activo, vinculado: v.user_id !== null, vinculadoEn: v.vinculado_en }));
}

/** Ficha del vendedor de la sesión (RLS: solo la propia). */
export async function miFichaVendedor(sb: SupabaseClient): Promise<{ id: string; nombre: string } | null> {
  const r = revisar<{ id: string; nombre: string }[]>(await sb.from("vendedores").select("id, nombre").eq("activo", true).limit(2));
  return r && r.length === 1 ? r[0]! : null;
}

/** Comisión de un pedido (detalle del portal de Mauricio). */
export async function comisionDePedido(sb: SupabaseClient, pedidoId: string) {
  const r = revisar<{ id: string; tasa: number | string; base_tipo: string; base_monto: number; monto: number; estado: EstadoComision; ganada_en: string | null; anulada_en: string | null; vendedores: { nombre: string } | { nombre: string }[] | null }[]>(
    await sb.from("comisiones").select("id, tasa, base_tipo, base_monto, monto, estado, ganada_en, anulada_en, vendedores(nombre)").eq("pedido_id", pedidoId).limit(1),
  );
  const c = r?.[0];
  if (!c) return null;
  const movs = revisar<{ id: number; tipo: TipoMovimiento; efecto_ganada: number; motivo: string; creado_en: string }[]>(
    await sb.from("movimientos_comision").select("id, tipo, efecto_ganada, motivo, creado_en").eq("comision_id", c.id).order("id"),
  );
  return {
    vendedor: uno(c.vendedores)?.nombre ?? "",
    tasa: Number(c.tasa), baseTipo: c.base_tipo, baseMonto: Number(c.base_monto), monto: Number(c.monto),
    estado: c.estado, ganadaEn: c.ganada_en, anuladaEn: c.anulada_en,
    movimientos: (movs ?? []).map((m) => ({ id: m.id, tipo: m.tipo, efectoGanada: Number(m.efecto_ganada), motivo: m.motivo, creadoEn: m.creado_en })),
  };
}
