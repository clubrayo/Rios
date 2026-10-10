import "server-only";
import { clienteAnonimo } from "../supabase/servidor";
import { cargarCatalogo } from "../portal/repo";
import type { DatosEmpresa, FuenteDatos, ProductoCatalogo } from "./tipos";

/**
 * Fuente de datos con Supabase para el sitio público (MODO_DATOS=supabase).
 * Lee solo tablas de lectura pública (catálogo activo, cobertura, reglas) con la clave anónima.
 */
export function fuenteSupabase(): FuenteDatos {
  const sb = clienteAnonimo();
  if (!sb) throw new Error("MODO_DATOS=supabase requiere NEXT_PUBLIC_SUPABASE_URL y NEXT_PUBLIC_SUPABASE_ANON_KEY.");
  let carga: ReturnType<typeof cargarCatalogo> | null = null;
  const datos = () => (carga ??= cargarCatalogo(sb, true));
  return {
    modo: "supabase",
    async empresa(): Promise<DatosEmpresa> {
      const c = (await datos()).configuracion;
      const ventas = c.correos_ventas.filter((x) => x.toLowerCase().startsWith("ventas"));
      return {
        razonSocial: c.razon_social,
        nombreFantasia: c.nombre_fantasia,
        rut: c.rut,
        giro: c.giro,
        direccion: c.direccion,
        comuna: "",
        telefono: c.telefono,
        whatsapp: c.whatsapp.replace(/\D/g, ""),
        correosVentas: ventas.length ? ventas : c.correos_ventas,
        sitioWeb: c.sitio_web ?? "",
      };
    },
    reglas: async () => (await datos()).reglas,
    productos: async (): Promise<ProductoCatalogo[]> =>
      (await datos()).productos.map((p) => ({ ...p, usoSugerido: "", descripcion: p.descripcion })),
    tramos: async () => [],
    coberturas: async () => (await datos()).coberturas,
  };
}
