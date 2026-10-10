/** Llamada JSON desde el navegador. Devuelve el cuerpo y el estado sin lanzar excepciones. */
export async function enviarJson<T = Record<string, unknown>>(url: string, metodo: string, cuerpo?: unknown): Promise<{ estado: number; datos: T & { ok?: boolean; error?: string } }> {
  try {
    const res = await fetch(url, {
      method: metodo,
      headers: cuerpo === undefined ? undefined : { "Content-Type": "application/json" },
      body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
      credentials: "same-origin",
    });
    const datos = (await res.json().catch(() => ({}))) as T & { ok?: boolean; error?: string };
    return { estado: res.status, datos };
  } catch {
    return { estado: 0, datos: { ok: false, error: "No pudimos conectar con el servidor. Revisa tu conexión." } as T & { ok?: boolean; error?: string } };
  }
}
