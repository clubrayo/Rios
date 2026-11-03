import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { configSupabase } from "@/lib/supabase/config";

/**
 * Renueva la sesión de Supabase en las rutas con autenticación y redirige al
 * ingreso a quien entra al portal sin sesión. Es solo la primera barrera:
 * cada página y cada API del portal vuelve a verificar que el usuario sea
 * propietario, y la base lo exige otra vez con RLS.
 */
export async function proxy(request: NextRequest) {
  let respuesta = NextResponse.next({ request });
  const cfg = configSupabase();
  if (!cfg) return respuesta;

  const supabase = createServerClient(cfg.url, cfg.anonKey, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (lista) => {
        for (const { name, value } of lista) request.cookies.set(name, value);
        respuesta = NextResponse.next({ request });
        for (const { name, value, options } of lista) respuesta.cookies.set(name, value, options);
      },
    },
  });

  const { data } = await supabase.auth.getUser();
  const ruta = request.nextUrl.pathname;
  const privada = ["/portal", "/reparto", "/ventas"].some((r) => ruta === r || ruta.startsWith(`${r}/`));
  if (!data.user && privada) {
    const destino = request.nextUrl.clone();
    destino.pathname = "/ingresar";
    destino.search = `?siguiente=${encodeURIComponent(ruta)}`;
    return NextResponse.redirect(destino);
  }
  return respuesta;
}

export const config = {
  matcher: ["/portal/:path*", "/reparto/:path*", "/api/reparto/:path*", "/ventas/:path*", "/api/ventas/:path*", "/cuenta/:path*", "/ingresar", "/api/portal/:path*", "/api/cuenta/:path*", "/api/auth/:path*"],
};
