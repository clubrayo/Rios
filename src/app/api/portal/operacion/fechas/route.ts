import { conPropietario } from "@/lib/portal/guardia";
import { fallo, leerJson, ok } from "@/lib/portal/api";
import { fechaCalendario, quitarFechaCalendario } from "@/lib/portal/esquemas-operacion";
import { traducirError } from "@/lib/portal/repo";

const tabla = (t: "sin_entrega" | "extra") => (t === "sin_entrega" ? "fechas_sin_entrega" : "fechas_reparto_extra");

/** Agrega un feriado / día sin reparto, o un día extra con reparto. */
export const POST = conPropietario(async ({ sb, req }) => {
  const v = fechaCalendario.safeParse(await leerJson(req, 2_000));
  if (!v.success) return fallo(400, v.error.issues[0]?.message ?? "Datos no válidos.");
  const r = await sb.from(tabla(v.data.tipo)).upsert({ fecha: v.data.fecha, motivo: v.data.motivo }).select("fecha");
  const e = traducirError(r.error);
  if (e) throw e;
  return ok({}, 201);
});

export const DELETE = conPropietario(async ({ sb, req }) => {
  const v = quitarFechaCalendario.safeParse(await leerJson(req, 1_000));
  if (!v.success) return fallo(400, "Datos no válidos.");
  const r = await sb.from(tabla(v.data.tipo)).delete().eq("fecha", v.data.fecha).select("fecha");
  const e = traducirError(r.error);
  if (e) throw e;
  return ok();
});
