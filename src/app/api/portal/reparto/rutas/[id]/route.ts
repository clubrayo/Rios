import { conPropietario } from "@/lib/portal/guardia";
import { exigirUuid, fallo, leerJson, ok } from "@/lib/portal/api";
import { accionRuta } from "@/lib/portal/esquemas-operacion";
import { cargarManifiesto, rpc } from "@/lib/reparto/repo";
import { optimizarRutaConProveedor } from "@/lib/reparto/servicio";

export const GET = conPropietario<{ id: string }>(async ({ sb, params }) => {
  exigirUuid(params.id);
  return ok({ manifiesto: await cargarManifiesto(sb, params.id) });
});

export const POST = conPropietario<{ id: string }>(async ({ sb, req, params }) => {
  exigirUuid(params.id);
  const v = accionRuta.safeParse(await leerJson(req, 20_000));
  if (!v.success) return fallo(400, v.error.issues[0]?.message ?? "Datos no válidos.");
  const a = v.data;
  switch (a.accion) {
    case "iniciar":
      await rpc(sb, "iniciar_ruta", { p_ruta: params.id });
      break;
    case "cerrar":
      await rpc(sb, "cerrar_ruta", { p_ruta: params.id });
      break;
    case "asignar_repartidor":
      await rpc(sb, "asignar_repartidor_ruta", { p_ruta: params.id, p_repartidor: a.repartidorId });
      break;
    case "reordenar":
      await rpc(sb, "reordenar_ruta", { p_ruta: params.id, p_paradas: a.paradas, p_fuente: "manual", p_detalle: "Ordenado manualmente en el portal" });
      break;
    case "optimizar":
      return ok({ resultado: await optimizarRutaConProveedor(sb, params.id) });
  }
  return ok();
});
