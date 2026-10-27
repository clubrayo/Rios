/** Tipos de archivo aceptados como comprobante, verificados por su firma (no por la extensión). */
export const TIPOS_COMPROBANTE = ["image/jpeg", "image/png", "image/webp", "application/pdf"] as const;
export type TipoComprobante = (typeof TIPOS_COMPROBANTE)[number];
export const MAX_COMPROBANTE_BYTES = 4 * 1024 * 1024;

export function tipoPorFirma(b: Uint8Array): TipoComprobante | null {
  const h = (i: number) => b[i];
  if (b.length >= 3 && h(0) === 0xff && h(1) === 0xd8 && h(2) === 0xff) return "image/jpeg";
  if (b.length >= 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((x, i) => h(i) === x)) return "image/png";
  if (b.length >= 4 && h(0) === 0x25 && h(1) === 0x50 && h(2) === 0x44 && h(3) === 0x46) return "application/pdf";
  if (b.length >= 12 && h(0) === 0x52 && h(1) === 0x49 && h(2) === 0x46 && h(3) === 0x46 && h(8) === 0x57 && h(9) === 0x45 && h(10) === 0x42 && h(11) === 0x50) return "image/webp";
  return null;
}
