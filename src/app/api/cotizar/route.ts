import { NextResponse } from "next/server";
import { obtenerFuente } from "@/lib/datos/fuente";
import { cotizarPublico } from "@/lib/cotizador/servicio";
import { crearLimitador } from "@/lib/limite";

const permitir = crearLimitador(30, 60_000); // 30 cotizaciones por minuto por IP

export async function POST(req: Request) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (!permitir(ip)) {
    return NextResponse.json({ ok: false, tipo: "limite", mensaje: "Demasiadas solicitudes. Espera un minuto e inténtalo de nuevo." }, { status: 429 });
  }
  if (Number(req.headers.get("content-length") ?? 0) > 10_000) {
    return NextResponse.json({ ok: false, tipo: "entrada_invalida", errores: [{ campo: "solicitud", mensaje: "Solicitud demasiado grande." }] }, { status: 413 });
  }
  let cuerpo: unknown;
  try {
    cuerpo = await req.json();
  } catch {
    return NextResponse.json({ ok: false, tipo: "entrada_invalida", errores: [{ campo: "solicitud", mensaje: "El cuerpo debe ser JSON." }] }, { status: 400 });
  }
  const r = await cotizarPublico(cuerpo, obtenerFuente());
  return NextResponse.json(r, { status: r.ok ? 200 : r.tipo === "entrada_invalida" ? 400 : 422 });
}
