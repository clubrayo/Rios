import { conPropietario } from "@/lib/portal/guardia";
import { fallo, leerJson, ok } from "@/lib/portal/api";
import { coberturaOperacion } from "@/lib/portal/esquemas-operacion";
import { traducirError } from "@/lib/portal/repo";

/** Cobertura y costo de despacho por comuna. */
export const PUT = conPropietario(async ({ sb, req }) => {
  const v = coberturaOperacion.safeParse(await leerJson(req, 1_000));
  if (!v.success) return fallo(400, v.error.issues[0]?.message ?? "Datos no válidos.");
  const r = await sb.from("cobertura_comunas")
    .update({ costo_despacho_neto: v.data.costoDespachoNeto, activa: v.data.activa })
    .eq("comuna", v.data.comuna).select("comuna");
  const e = traducirError(r.error);
  if (e) throw e;
  if (!r.data?.length) return fallo(404, "Comuna no encontrada.");
  return ok();
});
