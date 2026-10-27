import { createHash, timingSafeEqual } from "node:crypto";

/** Extrae el secreto de "Authorization: Bearer <secreto>". */
export function secretoDeEncabezado(h: string | null): string | null {
  const m = h?.match(/^Bearer\s+(\S{32,512})$/);
  return m ? m[1]! : null;
}

/** Comparación en tiempo constante (sobre los hash, para no filtrar el largo). */
export function secretoCoincide(recibido: string | null, esperado: string | undefined): boolean {
  if (!recibido || !esperado || esperado.length < 32) return false;
  const a = createHash("sha256").update(recibido).digest();
  const b = createHash("sha256").update(esperado).digest();
  return timingSafeEqual(a, b);
}
