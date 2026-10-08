import { NextResponse } from "next/server";
import { obtenerFuente } from "@/lib/datos/fuente";
import { disponibilidad } from "@/lib/cotizador/servicio";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json(await disponibilidad(obtenerFuente()), { headers: { "Cache-Control": "no-store" } });
}
