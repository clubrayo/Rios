import { clienteSesion } from "@/lib/supabase/servidor";
import { ok } from "@/lib/portal/api";

export async function POST() {
  const sb = await clienteSesion();
  if (sb) await sb.auth.signOut();
  return ok({ destino: "/" });
}
