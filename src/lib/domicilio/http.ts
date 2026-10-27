import "server-only";
import { NextResponse } from "next/server";
import { ErrorDatos } from "../portal/repo";

/** IP del cliente detrás de Netlify u otro proxy (solo para limitar abusos; no se guarda). */
export function ipCliente(req: Request): string {
  return (
    req.headers.get("x-nf-client-connection-ip") ||
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-real-ip") ||
    "local"
  );
}

const SIN_CACHE = { "Cache-Control": "no-store" };

export const responder = (datos: Record<string, unknown>, estado = 200) => NextResponse.json(datos, { status: estado, headers: SIN_CACHE });

export function responderError(e: unknown) {
  if (e instanceof ErrorDatos) return responder({ ok: false, error: e.message }, e.estado);
  console.error("[domicilio]", e);
  return responder({ ok: false, error: "Ocurrió un error inesperado. Inténtalo de nuevo." }, 500);
}
