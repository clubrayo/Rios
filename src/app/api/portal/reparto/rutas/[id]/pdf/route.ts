import { conPropietario } from "@/lib/portal/guardia";
import { exigirUuid } from "@/lib/portal/api";
import { respuestaPdfManifiesto } from "@/lib/reparto/pdf-respuesta";

export const GET = conPropietario<{ id: string }>(async ({ sb, req, params }) => {
  exigirUuid(params.id);
  return respuestaPdfManifiesto(sb, params.id, new URL(req.url).searchParams.get("descargar") === "1");
});
