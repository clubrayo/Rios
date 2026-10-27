// ALTERNATIVA a n8n: Netlify Scheduled Function.
// Copiar a netlify/functions/planificacion.mjs. Netlify programa en UTC y limita la
// ejecución a 30 segundos: se programan las dos horas UTC que pueden corresponder a las
// 00:30 de Santiago (03:30 en verano, 04:30 en invierno); solo actúa la que cae a medianoche
// en Chile. El proceso además es idempotente.
// Variables en Netlify: PROCESO_PLANIFICACION_SECRETO y URL (Netlify la define sola).
export default async () => {
  // Solo una de las dos ejecuciones cae a las 00:xx en Santiago; la otra se omite.
  const hora = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/Santiago", hour: "2-digit", hourCycle: "h23" }).format(new Date()));
  if (hora !== 0) return console.log("omitida: en Santiago son las", hora);
  const r = await fetch(`${process.env.URL}/api/procesos/planificar`, {
    method: "POST",
    headers: { authorization: `Bearer ${process.env.PROCESO_PLANIFICACION_SECRETO}`, "content-type": "application/json" },
    body: "{}",
  });
  console.log("planificación", r.status, await r.text());
};

export const config = { schedule: "30 3,4 * * *" };
