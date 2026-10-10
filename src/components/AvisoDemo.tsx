/** Franja superior: indica qué precios aún son de demostración y que el cotizador público es referencial. */
export function AvisoDemo({ modoDemo, preciosPendientes }: { modoDemo: boolean; preciosPendientes: string | null }) {
  return (
    <div role="note" className="bg-aviso text-aviso-texto">
      <p className="contenedor py-2 text-center text-sm">
        {modoDemo && <strong>Sitio en modo demostración. </strong>}
        {preciosPendientes && `Los precios de ${preciosPendientes} aún no son los vigentes. `}
        El cotizador del sitio entrega precios referenciales.
      </p>
    </div>
  );
}
