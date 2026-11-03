/**
 * Decisión de acceso al portal privado. Función pura para poder probarla.
 * El rol de propietario se lee de la base (tabla propietarios vía es_propietario()),
 * nunca de datos que el usuario pueda declarar (nombre, metadatos de registro, etc.).
 */
export type DecisionAcceso =
  | { permitido: true }
  | { permitido: false; estado: 503; motivo: "no_configurado" }
  | { permitido: false; estado: 401; motivo: "sin_sesion" }
  | { permitido: false; estado: 403; motivo: "no_propietario" };

export function decidirAcceso(p: { configurado: boolean; userId: string | null; esPropietario: boolean }): DecisionAcceso {
  if (!p.configurado) return { permitido: false, estado: 503, motivo: "no_configurado" };
  if (!p.userId) return { permitido: false, estado: 401, motivo: "sin_sesion" };
  if (!p.esPropietario) return { permitido: false, estado: 403, motivo: "no_propietario" };
  return { permitido: true };
}

export const MENSAJES_ACCESO: Record<Exclude<DecisionAcceso, { permitido: true }>["motivo"], string> = {
  no_configurado: "El portal aún no está conectado a la base de datos.",
  sin_sesion: "Debes iniciar sesión.",
  no_propietario: "No tienes acceso a esta sección.",
};

/** Evita redirecciones abiertas: solo rutas internas. */
export function destinoSeguro(siguiente: string | null | undefined, porDefecto: string): string {
  if (!siguiente || !siguiente.startsWith("/") || siguiente.startsWith("//") || siguiente.includes("\\")) return porDefecto;
  return siguiente;
}

/** Destino después de ingresar, según el rol guardado en la base (nunca lo que declare el usuario). */
export function destinoPorRol(rol: { esPropietario: boolean; esRepartidor: boolean; esVendedor?: boolean }, siguiente: string | null | undefined): string {
  if (rol.esPropietario) return destinoSeguro(siguiente, "/portal");
  if (rol.esRepartidor) return destinoSeguro(siguiente?.startsWith("/reparto") ? siguiente : null, "/reparto");
  if (rol.esVendedor) return destinoSeguro(siguiente?.startsWith("/ventas") ? siguiente : null, "/ventas");
  const privada = (s: string | null | undefined) => !!s && ["/portal", "/reparto", "/ventas"].some((r) => s === r || s.startsWith(`${r}/`));
  return destinoSeguro(privada(siguiente) ? null : siguiente, "/cuenta");
}
