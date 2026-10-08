import Link from "next/link";

export default function NoEncontrada() {
  return (
    <div className="contenedor max-w-2xl py-20">
      <h1 className="text-4xl font-bold">No encontramos esta página</h1>
      <p className="mt-3 text-lg text-marino-suave">Puede que la dirección esté mal escrita o que la página ya no exista.</p>
      <div className="mt-8 flex flex-wrap gap-3">
        <Link href="/" className="boton boton-primario">Ir al inicio</Link>
        <Link href="/cotizar" className="boton boton-secundario">Cotizar pedido</Link>
      </div>
    </div>
  );
}
