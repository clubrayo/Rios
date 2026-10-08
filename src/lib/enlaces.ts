/** Enlace wa.me con texto opcional. `numero` en dígitos: 56985006457 */
export function enlaceWhatsApp(numero: string, texto?: string): string {
  const base = `https://wa.me/${numero.replace(/\D/g, "")}`;
  return texto ? `${base}?text=${encodeURIComponent(texto)}` : base;
}
