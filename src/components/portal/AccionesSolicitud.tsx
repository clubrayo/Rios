"use client";

import { useState } from "react";
import { enviarJson } from "@/lib/http-cliente";

export function ResolverVinculo({ id }: { id: string }) {
  const [error, setError] = useState<string | null>(null);
  const resolver = async (aprobar: boolean) => {
    if (!window.confirm(aprobar ? "¿Dar acceso a esta cuenta como cliente de esta empresa? No le da acceso al portal." : "¿Rechazar este vínculo?")) return;
    const r = await enviarJson(`/api/portal/vinculos/${id}`, "POST", { aprobar });
    if (!r.datos.ok) return setError(r.datos.error ?? "No se pudo resolver.");
    window.location.reload();
  };
  return (
    <span className="flex flex-wrap items-center gap-2">
      <button type="button" className="boton boton-primario" onClick={() => resolver(true)}>Aprobar</button>
      <button type="button" className="boton boton-secundario" onClick={() => resolver(false)}>Rechazar</button>
      {error && <span role="alert" className="text-sm text-error">{error}</span>}
    </span>
  );
}

export function DescartarSolicitud({ id }: { id: string }) {
  return (
    <button type="button" className="boton boton-secundario" onClick={async () => {
      if (!window.confirm("¿Descartar esta solicitud?")) return;
      await enviarJson(`/api/portal/solicitudes/${id}`, "POST", { estado: "descartada" });
      window.location.reload();
    }}>Descartar</button>
  );
}
