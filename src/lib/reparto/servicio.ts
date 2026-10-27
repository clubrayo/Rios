import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ErrorDatos } from "../portal/repo";
import { minutosDe, ventanaDeFecha, type HorarioSemana } from "../chile/horario-semana";
import { aConfigDomicilio } from "../domicilio/servicio";
import { cargarManifiesto, rpc } from "./repo";
import { configMapas, ErrorMapas, geocodificar, optimizarRuta, type Fetch } from "./mapas/ors";

/** Ventana de reparto del día de la ruta, en segundos desde medianoche (horario por día o referencia general). */
function ventanaSegundos(c: { hora_inicio_entrega: number; hora_fin_entrega: number; horario_reparto: HorarioSemana | null }, fecha: string) {
  const v = ventanaDeFecha(c.horario_reparto, fecha);
  return v ? { inicio: minutosDe(v.inicio) * 60, fin: minutosDe(v.fin) * 60 } : { inicio: Number(c.hora_inicio_entrega) * 3600, fin: Number(c.hora_fin_entrega) * 3600 };
}

/** Minutos promedio por parada para estimar la ruta (no hay dato de la empresa; editable en .env). */
const servicioMin = () => Math.min(Math.max(Number(process.env.REPARTO_MINUTOS_POR_PARADA ?? 5) || 5, 1), 60);

export async function geocodificarPedido(sb: SupabaseClient, pedidoId: string, f?: Fetch) {
  const cfg = configMapas();
  if (!cfg) throw new ErrorDatos(400, "No hay un servicio de mapas configurado. Ingresa las coordenadas manualmente (cópialas desde Google Maps).");
  const { data, error } = await sb.from("pedidos_domicilio").select("id, direccion, comuna").eq("id", pedidoId).maybeSingle();
  if (error || !data) throw new ErrorDatos(404, "Pedido no encontrado.");
  let r;
  try {
    r = await geocodificar(cfg, data.direccion as string, data.comuna as string, f);
  } catch (e) {
    throw new ErrorDatos(502, e instanceof ErrorMapas ? e.message : "No pudimos consultar el servicio de mapas.");
  }
  if (!r) {
    await rpc(sb, "actualizar_ubicacion", { p_id: pedidoId, p_lat: null, p_lng: null, p_fuente: "proveedor", p_detalle: "El servicio de mapas no encontró la dirección con precisión" });
    return { ubicado: false as const };
  }
  await rpc(sb, "actualizar_ubicacion", { p_id: pedidoId, p_lat: r.lat, p_lng: r.lng, p_fuente: "proveedor", p_detalle: r.etiqueta.slice(0, 200) });
  return { ubicado: true as const, ...r };
}

/**
 * Pide al servicio de rutas el orden de visita de las paradas pendientes (por calles,
 * desde el punto de salida, con capacidad y ventana horaria) y lo guarda. Las paradas sin
 * coordenadas o que el servicio no pudo asignar quedan al final y se informan.
 */
export async function optimizarRutaConProveedor(sb: SupabaseClient, rutaId: string, f?: Fetch) {
  const cfg = configMapas();
  if (!cfg) throw new ErrorDatos(400, "No hay un servicio de rutas configurado. Puedes ordenar las paradas manualmente.");
  const m = await cargarManifiesto(sb, rutaId);
  const [cdom, conf] = await Promise.all([
    sb.from("configuracion_domicilio").select("*").eq("id", 1).single(),
    sb.from("configuracion").select("hora_inicio_entrega, hora_fin_entrega, horario_reparto").eq("id", 1).single(),
  ]);
  if (cdom.error || conf.error) throw new ErrorDatos(500, "No pudimos leer la configuración.");
  const cd = aConfigDomicilio(cdom.data);
  if (cd.depositoLat === null || cd.depositoLng === null) throw new ErrorDatos(400, "Configura las coordenadas del punto de salida en Operación.");
  const pendientes = m.paradas.filter((p) => p.estado === "pendiente");
  const conCoord = pendientes.filter((p) => p.pedido.lat !== null && p.pedido.lng !== null);
  const sinCoord = pendientes.filter((p) => p.pedido.lat === null || p.pedido.lng === null).map((p) => p.id);
  let r;
  try {
    r = await optimizarRuta(cfg, {
      deposito: { lat: cd.depositoLat, lng: cd.depositoLng },
      regresar: cd.regresarAlDeposito,
      capacidad: m.vehiculo?.capacidad ?? 1_000,
      ventana: ventanaSegundos(conf.data, m.ruta.fecha),
      servicioMin: servicioMin(),
      paradas: conCoord.map((p) => ({ id: p.id, lat: p.pedido.lat!, lng: p.pedido.lng!, carga: p.carga })),
    }, f);
  } catch (e) {
    throw new ErrorDatos(502, e instanceof ErrorMapas ? e.message : "No pudimos consultar el servicio de rutas.");
  }
  const orden = [...r.orden, ...conCoord.map((p) => p.id).filter((id) => !r.orden.includes(id)), ...sinCoord];
  const avisos: string[] = [];
  if (sinCoord.length) avisos.push(`${sinCoord.length} parada(s) sin ubicación quedaron al final`);
  if (r.sinAsignar.length) avisos.push(`${r.sinAsignar.length} parada(s) no caben en la capacidad u horario y quedaron al final`);
  const detalle = `OpenRouteService (VROOM)${avisos.length ? ` · ${avisos.join(" · ")}` : ""}`;
  await rpc(sb, "reordenar_ruta", {
    p_ruta: rutaId, p_paradas: orden, p_fuente: "proveedor", p_detalle: detalle.slice(0, 300),
    p_distancia: r.distanciaM === null ? null : Math.round(r.distanciaM), p_duracion: r.duracionS === null ? null : Math.round(r.duracionS),
  });
  return { orden, avisos, distanciaM: r.distanciaM, duracionS: r.duracionS };
}
