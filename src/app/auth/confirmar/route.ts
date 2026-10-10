import { NextResponse } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { clienteSesion } from "@/lib/supabase/servidor";
import { destinoSeguro } from "@/lib/auth/acceso";

/** Enlace de confirmación de correo enviado por Supabase Auth. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const siguiente = destinoSeguro(url.searchParams.get("siguiente"), "/cuenta");
  const sb = await clienteSesion();
  if (!sb) return NextResponse.redirect(new URL("/ingresar", url.origin));
  const tokenHash = url.searchParams.get("token_hash");
  const tipo = url.searchParams.get("type") as EmailOtpType | null;
  const codigo = url.searchParams.get("code");
  const r = tokenHash && tipo
    ? await sb.auth.verifyOtp({ token_hash: tokenHash, type: tipo })
    : codigo
      ? await sb.auth.exchangeCodeForSession(codigo)
      : { error: new Error("sin token") };
  return NextResponse.redirect(new URL(r.error ? "/ingresar?error=confirmacion" : siguiente, url.origin));
}
