/**
 * Configuración pública de Supabase. La clave "anon" es pública por diseño:
 * la seguridad la dan RLS y las funciones con verificación de propietario.
 * No se usa la clave service_role en la aplicación.
 */
export interface ConfigSupabase {
  url: string;
  anonKey: string;
}

export function configSupabase(env: Record<string, string | undefined> = process.env): ConfigSupabase | null {
  const url = env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const anonKey = env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  if (!url || !anonKey || url.includes("xxxxxxxx")) return null;
  return { url, anonKey };
}
