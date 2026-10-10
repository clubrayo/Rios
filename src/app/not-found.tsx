import Link from "next/link";

export default function NoEncontrada() {
  return (
    <main className="contenedor max-w-2xl py-20">
      <p className="font-display text-xl font-bold">Ríos de Manantiales</p>
      <h1 className="mt-6 text-4xl font-bold">No encontramos esta página</h1>
      <p className="mt-3 text-lg text-marino-suave">Puede que la dirección esté mal escrita, que la página ya no exista o que no tengas acceso a ella.</p>
      <div className="mt-8 flex flex-wrap gap-3">
        <Link href="/" className="boton boton-primario">Ir al inicio</Link>
        <Link href="/cotizar" className="boton boton-secundario">Cotizar pedido</Link>
      </div>
    </main>
  );
}
