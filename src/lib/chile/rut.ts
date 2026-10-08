/**
 * Validación y formato de RUT chileno (módulo 11).
 * Se usa para validar datos de clientes antes de cotizar o facturar.
 */

export function limpiarRut(rut: string): string {
  return rut.replace(/[^0-9kK]/g, "").toUpperCase();
}

export function calcularDv(cuerpo: string): string {
  let suma = 0;
  let factor = 2;
  for (let i = cuerpo.length - 1; i >= 0; i--) {
    suma += Number(cuerpo[i]) * factor;
    factor = factor === 7 ? 2 : factor + 1;
  }
  const resto = 11 - (suma % 11);
  if (resto === 11) return "0";
  if (resto === 10) return "K";
  return String(resto);
}

export function validarRut(rut: string): boolean {
  const limpio = limpiarRut(rut);
  if (limpio.length < 2) return false;
  const cuerpo = limpio.slice(0, -1);
  const dv = limpio.slice(-1);
  if (!/^\d{1,8}$/.test(cuerpo)) return false;
  return calcularDv(cuerpo) === dv;
}

/** Formato normalizado para guardar en BD: 77169576-0 */
export function normalizarRut(rut: string): string | null {
  if (!validarRut(rut)) return null;
  const limpio = limpiarRut(rut);
  return `${Number(limpio.slice(0, -1))}-${limpio.slice(-1)}`;
}

/** Formato para mostrar: 77.169.576-0 */
export function formatearRut(rut: string): string | null {
  const n = normalizarRut(rut);
  if (!n) return null;
  const [cuerpo, dv] = n.split("-") as [string, string];
  return `${cuerpo.replace(/\B(?=(\d{3})+(?!\d))/g, ".")}-${dv}`;
}
