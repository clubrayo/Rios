import { obtenerFuente } from "@/lib/datos/fuente";
import { categoriasConPrecioDemo } from "@/lib/datos/publico";
import { Encabezado } from "@/components/Encabezado";
import { Pie } from "@/components/Pie";
import { AvisoDemo } from "@/components/AvisoDemo";
import { BurbujaAyuda } from "@/components/BurbujaAyuda";
import { textoHorarioEntrega } from "@/lib/datos/horario-publico";

export default async function LayoutSitio({ children }: { children: React.ReactNode }) {
  const fuente = obtenerFuente();
  const [empresa, productos, reglas] = await Promise.all([fuente.empresa(), fuente.productos(), fuente.reglas()]);
  const preciosPendientes = categoriasConPrecioDemo(productos.filter((p) => p.activo));
  return (
    <>
      <a href="#contenido" className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded focus:bg-white focus:px-3 focus:py-2">
        Saltar al contenido
      </a>
      {(fuente.modo === "demo" || preciosPendientes) && <AvisoDemo modoDemo={fuente.modo === "demo"} preciosPendientes={preciosPendientes} />}
      <Encabezado empresa={empresa} />
      <main id="contenido">{children}</main>
      <Pie empresa={empresa} horarioEntrega={textoHorarioEntrega(reglas)} />
      <BurbujaAyuda whatsapp={empresa.whatsapp} />
    </>
  );
}
