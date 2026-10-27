import { conRepartidor } from "@/lib/portal/guardia";
import { exigirUuid, ok } from "@/lib/portal/api";
import { cargarManifiesto } from "@/lib/reparto/repo";

/** Manifiesto para el repartidor. RLS solo le muestra sus rutas: una ajena responde 404. */
export const GET = conRepartidor<{ id: string }>(async ({ sb, params }) => {
  exigirUuid(params.id);
  return ok({ manifiesto: await cargarManifiesto(sb, params.id) });
});
