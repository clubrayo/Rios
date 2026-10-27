import { z } from "zod";
import { normalizarRut, validarRut, limpiarRut } from "../chile/rut";

const textoOpcional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));

/**
 * Datos de un cliente o contacto. Se permite guardar contactos preliminares:
 * basta con un nombre o una razón social. El RUT es opcional, pero si se
 * informa debe ser válido y se guarda normalizado (77169576-0).
 */
const camposContacto = z.object({
    tipo: z.enum(["empresa", "persona"]),
    canal_origen: z.enum(["whatsapp", "correo", "telefono", "web"]),
    razon_social: textoOpcional(160),
    nombre_fantasia: textoOpcional(160),
    nombre_contacto: textoOpcional(120),
    rut: textoOpcional(14)
      .refine((v) => v === null || validarRut(v), "El RUT no es válido. Revisa el dígito verificador.")
      .transform((v) => (v ? normalizarRut(v) : null)),
    giro: textoOpcional(160),
    correo: textoOpcional(254)
      .refine((v) => v === null || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v), "El correo no es válido.")
      .transform((v) => (v ? v.toLowerCase() : null)),
    telefono: textoOpcional(30),
    direccion: textoOpcional(200),
    comuna: textoOpcional(60),
  });

export const esquemaContacto = camposContacto
  .extend({ tipo: camposContacto.shape.tipo.default("empresa") })
  .strict()
  .refine((c) => c.razon_social || c.nombre_contacto, { message: "Indica al menos un nombre o una razón social.", path: ["nombre_contacto"] });

export type DatosContacto = z.infer<typeof esquemaContacto>;

/**
 * Para editar: mismos campos, el canal de origen no cambia. Se arma desde los campos SIN
 * valor por defecto: con Zod 4 un default dentro de un campo opcional se aplicaría y una
 * edición parcial cambiaría el tipo a "empresa" sin que nadie lo pidiera.
 */
export const esquemaContactoEdicion = camposContacto.omit({ canal_origen: true }).partial().strict();

/** ¿La búsqueda parece un RUT? (dígitos con o sin puntos, guion y dígito verificador) */
export function pareceRut(q: string): boolean {
  const t = q.trim();
  return /^[0-9.\s-]+[0-9kK]?$/.test(t) && limpiarRut(t).length >= 3;
}

export const ETIQUETA_CANAL: Record<DatosContacto["canal_origen"], string> = {
  whatsapp: "WhatsApp",
  correo: "Correo",
  telefono: "Teléfono",
  web: "Web",
};
