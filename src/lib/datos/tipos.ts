import type { Cobertura, Producto, ReglasComerciales, TramoDescuento } from "../pricing/types";

/** Datos públicos de la empresa (los mismos de la tabla `configuracion`). */
export interface DatosEmpresa {
  razonSocial: string;
  nombreFantasia: string;
  rut: string; // formato 77169576-0
  giro: string;
  direccion: string;
  comuna: string;
  telefono: string; // +56985006457
  whatsapp: string; // solo dígitos: 56985006457
  correosVentas: string[];
  sitioWeb: string;
}

export interface ProductoCatalogo extends Producto {
  descripcion: string;
  usoSugerido: string;
}

/** Origen de los datos comerciales del sitio público: DEMO (sin credenciales) o Supabase. */
export interface FuenteDatos {
  modo: "demo" | "supabase";
  empresa(): Promise<DatosEmpresa>;
  reglas(): Promise<ReglasComerciales>;
  productos(): Promise<ProductoCatalogo[]>;
  tramos(): Promise<TramoDescuento[]>;
  coberturas(): Promise<Cobertura[]>;
}
