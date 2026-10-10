import "server-only";
import { createServerClient } from "@supabase/ssr";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { configSupabase } from "./config";

/**
 * Cliente con la sesión del usuario (cookies). Todas las consultas pasan por RLS
 * con la identidad de quien navega: el propietario ve lo suyo y nadie más.
 * Devuelve null si Supabase no está configurado.
 */
export async function clienteSesion(): Promise<SupabaseClient | null> {
  const cfg = configSupabase();
  if (!cfg) return null;
  const almacen = await cookies();
  return createServerClient(cfg.url, cfg.anonKey, {
    cookies: {
      getAll: () => almacen.getAll(),
      setAll: (lista) => {
        try {
          for (const { name, value, options } of lista) almacen.set(name, value, options);
        } catch {
          // Desde un componente de servidor no se pueden escribir cookies; el proxy las renueva.
        }
      },
    },
  });
}

/** Cliente anónimo (sin sesión) para leer el catálogo público. */
export function clienteAnonimo(): SupabaseClient | null {
  const cfg = configSupabase();
  if (!cfg) return null;
  return createClient(cfg.url, cfg.anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
}
