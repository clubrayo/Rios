import "server-only";
import { NextResponse } from "next/server";
import { ErrorDatos } from "./repo";

const SIN_CACHE = { "Cache-Control": "no-store" };

export function ok(datos: Record<string, unknown> = {}, estado = 200) {
  return NextResponse.json({ ok: true, ...datos }, { status: estado, headers: SIN_CACHE });
}

export function fallo(estado: number, error: string, extra: Record<string, unknown> = {}) {
  return NextResponse.json({ ok: false, error, ...extra }, { status: estado, headers: SIN_CACHE });
}

/** Convierte errores conocidos en respuestas; no expone detalles internos. */
export function manejarError(e: unknown) {
  if (e instanceof ErrorDatos) return fallo(e.estado, e.message);
  console.error("[portal]", e);
  return fallo(500, "Ocurrió un error inesperado. Inténtalo de nuevo.");
}

export async function leerJson(req: Request, maxBytes = 50_000): Promise<unknown> {
  if (Number(req.headers.get("content-length") ?? 0) > maxBytes) throw new ErrorDatos(413, "Solicitud demasiado grande.");
  const texto = await req.text();
  if (texto.length > maxBytes) throw new ErrorDatos(413, "Solicitud demasiado grande.");
  try {
    return texto ? JSON.parse(texto) : {};
  } catch {
    throw new ErrorDatos(400, "El cuerpo debe ser JSON.");
  }
}

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function exigirUuid(id: string) {
  if (!UUID.test(id)) throw new ErrorDatos(404, "No encontrado.");
}
