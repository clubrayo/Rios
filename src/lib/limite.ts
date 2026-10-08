/**
 * Límite de solicitudes por IP en memoria (ventana deslizante simple).
 * Suficiente para un solo servidor. En producción con varias instancias
 * conviene moverlo a la base de datos o a un almacén compartido.
 */
export function crearLimitador(maximo: number, ventanaMs: number) {
  const registros = new Map<string, number[]>();
  return function permitir(clave: string, ahora = Date.now()): boolean {
    const recientes = (registros.get(clave) ?? []).filter((t) => ahora - t < ventanaMs);
    if (recientes.length >= maximo) {
      registros.set(clave, recientes);
      return false;
    }
    recientes.push(ahora);
    registros.set(clave, recientes);
    if (registros.size > 10_000) registros.clear(); // evita crecimiento indefinido
    return true;
  };
}
