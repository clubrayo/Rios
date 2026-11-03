import "server-only";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { apiPropietario, apiRepartidor, apiVendedor, esRespuesta } from "@/lib/auth/servidor";
import { manejarError } from "./api";

type Manejador<P> = (ctx: { sb: SupabaseClient; usuario: User; req: Request; params: P }) => Promise<NextResponse | Response>;

/**
 * Envuelve una ruta de la API del portal: verifica sesión y rol de propietario
 * ANTES de leer el cuerpo o consultar datos, y traduce errores.
 */
export function conPropietario<P = Record<string, never>>(fn: Manejador<P>) {
  return async (req: Request, ctx?: { params?: Promise<P> }) => {
    const acceso = await apiPropietario();
    if (esRespuesta(acceso)) return acceso;
    try {
      const params = ((await ctx?.params) ?? {}) as P;
      return await fn({ sb: acceso.supabase, usuario: acceso.usuario, req, params });
    } catch (e) {
      return manejarError(e);
    }
  };
}

/** Igual que conPropietario, para las API del repartidor (sus rutas y paradas). */
export function conRepartidor<P = Record<string, never>>(fn: Manejador<P>) {
  return async (req: Request, ctx?: { params?: Promise<P> }) => {
    const acceso = await apiRepartidor();
    if (esRespuesta(acceso)) return acceso;
    try {
      const params = ((await ctx?.params) ?? {}) as P;
      return await fn({ sb: acceso.supabase, usuario: acceso.usuario, req, params });
    } catch (e) {
      return manejarError(e);
    }
  };
}

/** Igual que conPropietario, para las API del vendedor (sus pedidos y comisiones). */
export function conVendedor<P = Record<string, never>>(fn: Manejador<P>) {
  return async (req: Request, ctx?: { params?: Promise<P> }) => {
    const acceso = await apiVendedor();
    if (esRespuesta(acceso)) return acceso;
    try {
      const params = ((await ctx?.params) ?? {}) as P;
      return await fn({ sb: acceso.supabase, usuario: acceso.usuario, req, params });
    } catch (e) {
      return manejarError(e);
    }
  };
}
