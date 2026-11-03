import "server-only";
import { cache } from "react";
import { notFound, redirect } from "next/navigation";
import { NextResponse } from "next/server";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { clienteSesion } from "@/lib/supabase/servidor";
import { decidirAcceso, MENSAJES_ACCESO, type DecisionAcceso } from "./acceso";

export interface ContextoSesion {
  supabase: SupabaseClient | null;
  usuario: User | null;
  esPropietario: boolean;
  esRepartidor: boolean;
  esVendedor: boolean;
  decision: DecisionAcceso;
}

/**
 * Identidad verificada contra el servidor de autenticación (getUser) y rol
 * leído desde la base. Se memoriza por solicitud.
 */
export const contextoSesion = cache(async (): Promise<ContextoSesion> => {
  const supabase = await clienteSesion();
  if (!supabase) {
    return { supabase: null, usuario: null, esPropietario: false, esRepartidor: false, esVendedor: false, decision: decidirAcceso({ configurado: false, userId: null, esPropietario: false }) };
  }
  const { data } = await supabase.auth.getUser();
  const usuario = data.user ?? null;
  let esPropietario = false;
  let esRepartidor = false;
  let esVendedor = false;
  if (usuario) {
    const [r, rep, ven] = await Promise.all([supabase.rpc("es_propietario"), supabase.rpc("es_repartidor"), supabase.rpc("es_vendedor")]);
    esPropietario = r.error ? false : r.data === true;
    esRepartidor = rep.error ? false : rep.data === true;
    esVendedor = ven.error ? false : ven.data === true;
  }
  return { supabase, usuario, esPropietario, esRepartidor, esVendedor, decision: decidirAcceso({ configurado: true, userId: usuario?.id ?? null, esPropietario }) };
});

export type ContextoPropietario = { supabase: SupabaseClient; usuario: User };

/** Para páginas del portal: sin sesión => ingreso; sin rol => 404 (no revela que existe). */
export async function paginaPropietario(ruta: string): Promise<ContextoPropietario | { noConfigurado: true }> {
  const ctx = await contextoSesion();
  const d = ctx.decision;
  if (!d.permitido) {
    // En producción no se revela que el portal existe; el aviso técnico es solo para desarrollo.
    if (d.motivo === "no_configurado") {
      if (process.env.NODE_ENV === "production") notFound();
      return { noConfigurado: true };
    }
    if (d.motivo === "sin_sesion") redirect(`/ingresar?siguiente=${encodeURIComponent(ruta)}`);
    notFound();
  }
  return { supabase: ctx.supabase!, usuario: ctx.usuario! };
}

/** Para las API del portal: responde 503/401/403 en JSON si no corresponde. */
export async function apiPropietario(): Promise<ContextoPropietario | NextResponse> {
  const ctx = await contextoSesion();
  const d = ctx.decision;
  if (!d.permitido) {
    return NextResponse.json({ ok: false, error: MENSAJES_ACCESO[d.motivo] }, { status: d.estado, headers: { "Cache-Control": "no-store" } });
  }
  return { supabase: ctx.supabase!, usuario: ctx.usuario! };
}

/** Para las API de clientes registrados: requiere sesión (cualquier usuario). */
export async function apiUsuario(): Promise<{ supabase: SupabaseClient; usuario: User } | NextResponse> {
  const ctx = await contextoSesion();
  if (!ctx.supabase) return NextResponse.json({ ok: false, error: "Las cuentas de clientes aún no están habilitadas. Escríbenos por WhatsApp para cotizar." }, { status: 503 });
  if (!ctx.usuario) return NextResponse.json({ ok: false, error: MENSAJES_ACCESO.sin_sesion }, { status: 401 });
  return { supabase: ctx.supabase, usuario: ctx.usuario };
}

export function esRespuesta(x: unknown): x is NextResponse {
  return x instanceof NextResponse;
}

/**
 * Para las páginas del repartidor: sin sesión => ingreso; sin rol de repartidor => 404.
 * El rol se lee de la tabla `repartidores` (vinculada por Mauricio), no de datos del usuario.
 */
export async function paginaRepartidor(ruta: string): Promise<ContextoPropietario | { noConfigurado: true }> {
  const ctx = await contextoSesion();
  if (!ctx.supabase) {
    if (process.env.NODE_ENV === "production") notFound();
    return { noConfigurado: true };
  }
  if (!ctx.usuario) redirect(`/ingresar?siguiente=${encodeURIComponent(ruta)}`);
  if (!ctx.esRepartidor) notFound();
  return { supabase: ctx.supabase, usuario: ctx.usuario };
}

/** Para las API del repartidor: 503/401/403 en JSON si no corresponde. */
export async function apiRepartidor(): Promise<ContextoPropietario | NextResponse> {
  const ctx = await contextoSesion();
  const h = { headers: { "Cache-Control": "no-store" } };
  if (!ctx.supabase) return NextResponse.json({ ok: false, error: MENSAJES_ACCESO.no_configurado }, { status: 503, ...h });
  if (!ctx.usuario) return NextResponse.json({ ok: false, error: MENSAJES_ACCESO.sin_sesion }, { status: 401, ...h });
  if (!ctx.esRepartidor) return NextResponse.json({ ok: false, error: MENSAJES_ACCESO.no_propietario }, { status: 403, ...h });
  return { supabase: ctx.supabase, usuario: ctx.usuario };
}

/**
 * Para las páginas del vendedor: sin sesión => ingreso; sin rol de vendedor => 404.
 * El rol se lee de la tabla `vendedores` (habilitada por Mauricio), nunca del registro.
 */
export async function paginaVendedor(ruta: string): Promise<ContextoPropietario | { noConfigurado: true }> {
  const ctx = await contextoSesion();
  if (!ctx.supabase) {
    if (process.env.NODE_ENV === "production") notFound();
    return { noConfigurado: true };
  }
  if (!ctx.usuario) redirect(`/ingresar?siguiente=${encodeURIComponent(ruta)}`);
  if (!ctx.esVendedor) notFound();
  return { supabase: ctx.supabase, usuario: ctx.usuario };
}

/** Para las API del vendedor: 503/401/403 en JSON si no corresponde. */
export async function apiVendedor(): Promise<ContextoPropietario | NextResponse> {
  const ctx = await contextoSesion();
  const h = { headers: { "Cache-Control": "no-store" } };
  if (!ctx.supabase) return NextResponse.json({ ok: false, error: MENSAJES_ACCESO.no_configurado }, { status: 503, ...h });
  if (!ctx.usuario) return NextResponse.json({ ok: false, error: MENSAJES_ACCESO.sin_sesion }, { status: 401, ...h });
  if (!ctx.esVendedor) return NextResponse.json({ ok: false, error: MENSAJES_ACCESO.no_propietario }, { status: 403, ...h });
  return { supabase: ctx.supabase, usuario: ctx.usuario };
}
