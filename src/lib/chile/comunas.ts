/**
 * Las 52 comunas de la Región Metropolitana de Santiago.
 * La empresa informó despacho gratis a toda la Región Metropolitana.
 * Esta lista solo se usa para la semilla inicial; la cobertura vigente
 * se administra desde la tabla `coverage_communes` en el panel.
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

/** Normaliza nombres para comparar ("Ñuñoa" == "nunoa", "  LAS condes " == "las condes"). */
export function normalizarComuna(nombre: string): string {
  return nombre
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}
