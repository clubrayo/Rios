/** Franja superior mientras el sitio funcione sin base de datos. */
export function AvisoDemo({ preciosPendientes }: { preciosPendientes: string | null }) {
  return (
    <div role="note" className="bg-aviso text-aviso-texto">
      <p className="contenedor py-2 text-center text-sm">
        <strong>Sitio en modo demostración.</strong>{" "}
        {preciosPendientes ? `Los precios de ${preciosPendientes} aún no son los vigentes y las` : "Las"} cotizaciones no se guardan.
      </p>
    </div>
  );
}
