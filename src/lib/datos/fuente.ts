import { fuenteDemo } from "./demo";
import type { FuenteDatos } from "./tipos";

/**
 * Devuelve la fuente de datos según MODO_DATOS.
 * Hoy solo existe "demo" (valor por defecto). Cualquier otro valor falla de
 * forma explícita para no aparentar una conexión que todavía no existe.
 */
export function obtenerFuente(modo = process.env.MODO_DATOS ?? "demo"): FuenteDatos {
  if (modo === "demo") return fuenteDemo;
  throw new Error(
    `MODO_DATOS="${modo}" aún no está disponible. Usa MODO_DATOS=demo hasta validar la base de datos (ver docs/PENDIENTES.md).`,
  );
}
