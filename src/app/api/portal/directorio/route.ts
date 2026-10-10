import { conPropietario } from "@/lib/portal/guardia";
import { ok } from "@/lib/portal/api";
import { buscarDirectorio } from "@/lib/portal/repo";

export const GET = conPropietario(async ({ sb, req }) => {
  const q = new URL(req.url).searchParams.get("q") ?? "";
  return ok({ resultados: await buscarDirectorio(sb, q) });
});
