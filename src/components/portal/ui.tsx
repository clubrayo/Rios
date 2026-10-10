import type { EstadoCotizacion } from "@/lib/cotizacion-formal/tipos";

export const ESTADOS: Record<EstadoCotizacion, { texto: string; clase: string }> = {
  borrador: { texto: "Borrador", clase: "bg-slate-100 text-slate-700 ring-slate-300" },
  emitida: { texto: "Emitida", clase: "bg-sky-50 text-sky-800 ring-sky-300" },
  enviada: { texto: "Enviada", clase: "bg-indigo-50 text-indigo-800 ring-indigo-300" },
  aceptada: { texto: "Aceptada", clase: "bg-green-50 text-green-800 ring-green-300" },
  rechazada: { texto: "Rechazada", clase: "bg-red-50 text-red-800 ring-red-300" },
  vencida: { texto: "Vencida", clase: "bg-amber-50 text-amber-800 ring-amber-300" },
  reemplazada: { texto: "Reemplazada", clase: "bg-slate-50 text-slate-500 ring-slate-200 line-through" },
};

export function Estado({ estado }: { estado: EstadoCotizacion }) {
  const e = ESTADOS[estado];
  return <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${e.clase}`}>{e.texto}</span>;
}

export function Etiqueta({ children, tono = "gris" }: { children: React.ReactNode; tono?: "gris" | "verde" | "ambar" }) {
  const c = tono === "verde" ? "bg-green-50 text-green-800 ring-green-300" : tono === "ambar" ? "bg-amber-50 text-amber-800 ring-amber-300" : "bg-slate-100 text-slate-700 ring-slate-300";
  return <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${c}`}>{children}</span>;
}

export function Titulo({ children, accion }: { children: React.ReactNode; accion?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <h1 className="text-3xl font-bold sm:text-4xl">{children}</h1>
      {accion}
    </div>
  );
}

export function NoConfigurado() {
  return (
    <div className="rounded-xl bg-aviso p-6 text-aviso-texto">
      <p className="font-display text-xl font-bold">El portal aún no está conectado</p>
      <p className="mt-2">Configura NEXT_PUBLIC_SUPABASE_URL y NEXT_PUBLIC_SUPABASE_ANON_KEY y aplica las migraciones. Ver docs/PORTAL.md.</p>
    </div>
  );
}

export const fechaHora = (iso: string) =>
  new Date(iso).toLocaleString("es-CL", { timeZone: "America/Santiago", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

export const fechaCorta = (iso: string) => {
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${d}-${m}-${y}`;
};
