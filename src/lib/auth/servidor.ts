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
  decision: DecisionAcceso;
}

/**
 * Identidad verificada contra el servidor de autenticación (getUser) y rol
 * leído desde la base. Se memoriza por solicitud.
 */
export const contextoSesion = cache(async (): Promise<ContextoSesion> => {
  const supabase = await clienteSesion();
  if (!supabase) {
    return { supabase: null, usuario: null, esPropietario: false, decision: decidirAcceso({ configurado: false, userId: null, esPropietario: false }) };
  }
  const { data } = await supabase.auth.getUser();
  const usuario = data.user ?? null;
  let esPropietario = false;
  if (usuario) {
    const r = await supabase.rpc("es_propietario");
    esPropietario = r.error ? false : r.data === true;
  }
  return { supabase, usuario, esPropietario, decision: decidirAcceso({ configurado: true, userId: usuario?.id ?? null, esPropietario }) };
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
