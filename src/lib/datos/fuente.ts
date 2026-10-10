import { fuenteDemo } from "./demo";
import { fuenteSupabase } from "./supabase";
import type { FuenteDatos } from "./tipos";

/**
 * Devuelve la fuente de datos del sitio público según MODO_DATOS:
 * - "demo" (por defecto): datos incluidos en el código, sin credenciales.
 * - "supabase": catálogo, cobertura y reglas desde la base de datos.
 */
export function obtenerFuente(modo = process.env.MODO_DATOS ?? "demo"): FuenteDatos {
  if (modo === "demo") return fuenteDemo;
  if (modo === "supabase") return fuenteSupabase();
  throw new Error(`MODO_DATOS="${modo}" no es válido. Usa "demo" o "supabase".`);
}
