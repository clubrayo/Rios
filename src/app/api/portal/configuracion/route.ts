import { z } from "zod";
import { conPropietario } from "@/lib/portal/guardia";
import { fallo, leerJson, ok } from "@/lib/portal/api";
import { normalizarRut, validarRut } from "@/lib/chile/rut";
import { traducirError } from "@/lib/portal/repo";

const t = (max: number) => z.string().trim().max(max).nullish().transform((v) => (v ? v : null));
const esquema = z
  .object({
    condiciones_generales: t(2000),
    observaciones_defecto: t(1000),
    banco: t(80),
    tipo_cuenta: t(40),
    numero_cuenta: t(40),
    titular_cuenta: t(120),
    rut_titular: t(14).refine((v) => v === null || validarRut(v), "RUT del titular no válido.").transform((v) => (v ? normalizarRut(v) : null)),
    correo_pagos: t(254).refine((v) => v === null || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v), "Correo de pagos no válido."),
  })
  .strict();

export const PUT = conPropietario(async ({ sb, req }) => {
  const d = esquema.safeParse(await leerJson(req, 8000));
  if (!d.success) return fallo(400, d.error.issues[0]?.message ?? "Datos no válidos.");
  const r = await sb.from("configuracion_cotizacion").update(d.data).eq("id", 1);
  const err = traducirError(r.error);
  if (err) throw err;
  return ok();
});
