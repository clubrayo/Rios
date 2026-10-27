/**
 * Adaptador de OpenRouteService (https://openrouteservice.org):
 * - Geocodificación (Pelias): dirección + comuna -> coordenadas.
 * - Optimización (VROOM): orden de visitas que reduce el tiempo de viaje por calles,
 *   con punto de salida/regreso, capacidad del vehículo y ventana horaria de reparto.
 *
 * Es OPCIONAL. Sin MAPAS_PROVEEDOR=ors y ORS_API_KEY, el sistema usa el orden aproximado
 * (línea recta) o manual, y lo indica como tal. Las llamadas se hacen desde el servidor;
 * la clave nunca llega al navegador.
 */

export type Fetch = typeof fetch;

export interface ConfigMapas {
  proveedor: "ors";
  apiKey: string;
  base: string;
}

export function configMapas(env: Record<string, string | undefined> = process.env): ConfigMapas | null {
  if (env.MAPAS_PROVEEDOR !== "ors" || !env.ORS_API_KEY?.trim()) return null;
  return { proveedor: "ors", apiKey: env.ORS_API_KEY.trim(), base: (env.ORS_BASE_URL?.trim() || "https://api.openrouteservice.org").replace(/\/$/, "") };
}

export class ErrorMapas extends Error {}

// Rectángulo aproximado de la Región Metropolitana (igual que el validado en la base).
const RM = { latMin: -34.4, latMax: -32.8, lngMin: -71.8, lngMax: -69.7 };

export const dentroDeRM = (lat: number, lng: number) => lat >= RM.latMin && lat <= RM.latMax && lng >= RM.lngMin && lng <= RM.lngMax;

export interface ResultadoGeocodificacion {
  lat: number;
  lng: number;
  etiqueta: string;
  confianza: number;
}

/** Devuelve null si no se encontró una ubicación confiable dentro de la RM. */
export async function geocodificar(cfg: ConfigMapas, direccion: string, comuna: string, f: Fetch = fetch): Promise<ResultadoGeocodificacion | null> {
  const q = new URLSearchParams({
    api_key: cfg.apiKey,
    text: `${direccion}, ${comuna}, Región Metropolitana, Chile`,
    "boundary.country": "CL",
    "boundary.rect.min_lat": String(RM.latMin),
    "boundary.rect.max_lat": String(RM.latMax),
    "boundary.rect.min_lon": String(RM.lngMin),
    "boundary.rect.max_lon": String(RM.lngMax),
    size: "1",
  });
  const r = await f(`${cfg.base}/geocode/search?${q}`, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(10_000) });
  if (r.status === 429) throw new ErrorMapas("Se alcanzó el límite de consultas del servicio de mapas. Inténtalo más tarde.");
  if (!r.ok) throw new ErrorMapas(`El servicio de mapas respondió ${r.status}.`);
  const j = (await r.json()) as { features?: { geometry?: { coordinates?: [number, number] }; properties?: { label?: string; confidence?: number; layer?: string } }[] };
  const ft = j.features?.[0];
  const c = ft?.geometry?.coordinates;
  if (!ft || !c) return null;
  const [lng, lat] = c;
  const confianza = ft.properties?.confidence ?? 0;
  // Una coincidencia solo a nivel de comuna o región no sirve para entregar.
  const capa = ft.properties?.layer ?? "";
  if (!dentroDeRM(lat, lng) || confianza < 0.6 || ["locality", "localadmin", "county", "region", "country", "macroregion"].includes(capa)) return null;
  return { lat, lng, etiqueta: ft.properties?.label ?? "", confianza };
}

export interface ParadaOptimizar {
  id: string;
  lat: number;
  lng: number;
  carga: number;
}

export interface SolicitudOptimizacion {
  deposito: { lat: number; lng: number };
  regresar: boolean;
  capacidad: number;
  /** Ventana horaria del reparto en segundos desde medianoche (p. ej. 08:30 a 17:30). */
  ventana: { inicio: number; fin: number } | null;
  /** Minutos promedio de atención en cada parada. */
  servicioMin: number;
  paradas: ParadaOptimizar[];
}

export interface ResultadoOptimizacion {
  orden: string[];
  sinAsignar: string[];
  distanciaM: number | null;
  duracionS: number | null;
}

export async function optimizarRuta(cfg: ConfigMapas, s: SolicitudOptimizacion, f: Fetch = fetch): Promise<ResultadoOptimizacion> {
  if (s.paradas.length === 0) return { orden: [], sinAsignar: [], distanciaM: 0, duracionS: 0 };
  if (s.paradas.length > 50) throw new ErrorMapas("El plan gratuito del servicio de rutas admite hasta 50 paradas por ruta.");
  const escala = (x: number) => Math.round(x * 100); // capacidades enteras (0,5 bidón = 50)
  const ids = s.paradas.map((p) => p.id);
  const cuerpo = {
    jobs: s.paradas.map((p, i) => ({
      id: i + 1,
      location: [p.lng, p.lat],
      delivery: [escala(p.carga)],
      service: Math.round(s.servicioMin * 60),
    })),
    vehicles: [{
      id: 1,
      profile: "driving-car",
      start: [s.deposito.lng, s.deposito.lat],
      ...(s.regresar ? { end: [s.deposito.lng, s.deposito.lat] } : {}),
      capacity: [escala(s.capacidad)],
      ...(s.ventana ? { time_window: [s.ventana.inicio, s.ventana.fin] } : {}),
    }],
    options: { g: false },
  };
  const r = await f(`${cfg.base}/optimization`, {
    method: "POST",
    headers: { Authorization: cfg.apiKey, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(cuerpo),
    signal: AbortSignal.timeout(20_000),
  });
  if (r.status === 429) throw new ErrorMapas("Se alcanzó el límite de consultas del servicio de rutas. Inténtalo más tarde.");
  if (!r.ok) throw new ErrorMapas(`El servicio de rutas respondió ${r.status}.`);
  const j = (await r.json()) as {
    code?: number;
    routes?: { steps: { type: string; id?: number; job?: number }[]; distance?: number; duration?: number }[];
    unassigned?: { id: number }[];
    summary?: { distance?: number; duration?: number };
  };
  if (j.code !== undefined && j.code !== 0) throw new ErrorMapas("El servicio de rutas no pudo calcular el recorrido.");
  const pasos = j.routes?.[0]?.steps ?? [];
  const orden = pasos.filter((p) => p.type === "job").map((p) => ids[(p.job ?? p.id ?? 0) - 1]).filter((x): x is string => !!x);
  const sinAsignar = (j.unassigned ?? []).map((u) => ids[u.id - 1]).filter((x): x is string => !!x);
  return {
    orden,
    sinAsignar,
    distanciaM: j.summary?.distance ?? j.routes?.[0]?.distance ?? null,
    duracionS: j.summary?.duration ?? j.routes?.[0]?.duration ?? null,
  };
}
