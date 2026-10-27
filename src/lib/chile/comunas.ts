/**
 * Las 52 comunas de la Región Metropolitana de Santiago (referencia geográfica).
 * No todas tienen reparto: ver COMUNAS_REPARTO. La cobertura vigente se administra
 * en la tabla `cobertura_comunas` desde Portal › Operación.
 */
export const COMUNAS_RM: readonly string[] = [
  // Provincia de Santiago
  "Cerrillos", "Cerro Navia", "Conchalí", "El Bosque", "Estación Central",
  "Huechuraba", "Independencia", "La Cisterna", "La Florida", "La Granja",
  "La Pintana", "La Reina", "Las Condes", "Lo Barnechea", "Lo Espejo",
  "Lo Prado", "Macul", "Maipú", "Ñuñoa", "Pedro Aguirre Cerda",
  "Peñalolén", "Providencia", "Pudahuel", "Quilicura", "Quinta Normal",
  "Recoleta", "Renca", "San Joaquín", "San Miguel", "San Ramón",
  "Santiago", "Vitacura",
  // Provincia Cordillera
  "Puente Alto", "Pirque", "San José de Maipo",
  // Provincia Chacabuco
  "Colina", "Lampa", "Tiltil",
  // Provincia Maipo
  "San Bernardo", "Buin", "Calera de Tango", "Paine",
  // Provincia Melipilla
  "Melipilla", "Alhué", "Curacaví", "María Pinto", "San Pedro",
  // Provincia Talagante
  "Talagante", "El Monte", "Isla de Maipo", "Padre Hurtado", "Peñaflor",
] as const;

/**
 * Comunas con reparto informadas por la empresa el 26-10-2026 (36 comunas, despacho sin costo).
 * Las demás comunas de la RM quedan registradas pero sin cobertura.
 */
export const COMUNAS_REPARTO: readonly string[] = [
  "Buin", "Cerrillos", "Cerro Navia", "Colina", "Conchalí", "Estación Central",
  "Huechuraba", "Independencia", "La Cisterna", "La Florida", "La Granja", "La Reina",
  "Lampa", "Las Condes", "Lo Barnechea", "Lo Espejo", "Lo Prado", "Macul",
  "Maipú", "María Pinto", "Ñuñoa", "Padre Hurtado", "Pedro Aguirre Cerda", "Peñaflor",
  "Peñalolén", "Providencia", "Pudahuel", "Puente Alto", "Quilicura", "Quinta Normal",
  "Recoleta", "Renca", "San Bernardo", "San Miguel", "Santiago", "Vitacura",
] as const;

/** Normaliza nombres para comparar ("Ñuñoa" == "nunoa", "  LAS condes " == "las condes"). */
export function normalizarComuna(nombre: string): string {
  return nombre
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}
