/**
 * Número móvil chileno en formato para wa.me (solo dígitos, con 56).
 * Acepta "+56 9 1234 5678", "9 1234 5678", "912345678", "56912345678".
 * Devuelve null si no es un móvil chileno válido.
 */
export function telefonoWhatsApp(t: string | null | undefined): string | null {
  if (!t) return null;
  const d = t.replace(/\D/g, "");
  if (/^569\d{8}$/.test(d)) return d;
  if (/^9\d{8}$/.test(d)) return `56${d}`;
  return null;
}
