# Productos y precios (Etapa 5.4)

*Portal › Productos* administra el catálogo que usan todos los canales. Amplía la tabla `productos`
existente: no hay un catálogo paralelo.

## Qué puede hacer Mauricio

- **Agregar** productos (código, nombre, descripción, categoría, presentación o capacidad).
- **Modificar** todo salvo el código.
- **Habilitar y deshabilitar.**
- **Elegir canales:** empresas, domicilio o ambos.
- **Administrar precios.**
- **Configurar la operación:** envase retornable, unidades de carga y control de stock.
- **Buscar y filtrar** por nombre, código, categoría, estado y canal.
- **Crear y editar categorías.** Cada una puede marcarse como "cuenta para el mínimo de bidones".
  Las categorías no se borran: se desactivan.

## Reglas

| Tema | Regla |
|---|---|
| Identificador | `id` (UUID) estable. El código (SKU) es único, sin distinguir mayúsculas, y **no se puede cambiar**, porque pedidos y cotizaciones guardan el SKU. |
| Eliminar | Un producto usado en pedidos o cotizaciones no se puede eliminar, ni siquiera por SQL: se deshabilita. La interfaz no ofrece eliminar. |
| Deshabilitado | Deja de ofrecerse en todos los canales. Sigue visible en pedidos, cotizaciones y PDF anteriores. |
| Canales | Un producto habilitado solo se ofrece en los canales marcados. Los productos **nuevos parten sin canal**. Los que existían antes de la 5.4 quedaron disponibles para empresas, como funcionaban, y mantienen su configuración de domicilio. Sin canal, el producto no se publica, ni siquiera por PostgREST. |
| Precio empresas | **Neto**; el IVA se agrega al cotizar. Es obligatorio para ofrecerlo a empresas. Se puede marcar "de demostración": así no se puede emitir una cotización con él. |
| Precio domicilio | **Final, con IVA incluido.** Sin precio aparece "por confirmar" y no se puede pedir (regla anterior). |
| Envases | Solo los retornables tienen precio de envase nuevo: neto para empresas y final para domicilio. Sin precio de envase, el recambio es obligatorio. |
| Mínimo de bidones | Suman las unidades de las categorías marcadas. Hoy solo "Bidones" (4 a domicilio, 10 empresas). |
| Stock | Manual. Si el producto controla stock, no se vende más de lo disponible, a domicilio y a empresas. El sistema no lo descuenta: Mauricio lo ajusta. |
| Montos | Siempre en el servidor: `cotizar_pedido_domicilio` en la base y el motor de cotizaciones para empresas. El navegador solo envía producto y cantidad. |
| Descuentos, despacho, IVA, comisiones | Sin cambios. La comisión sigue siendo el 20 % del total sin IVA. |

## Historial y auditoría

- `cambios_precio_producto` registra cada cambio de los cuatro precios y de la marca "demostración":
  campo, valor anterior, valor nuevo, fecha y usuario. Lo llena la base y no se puede modificar.
  Se muestra en el detalle del producto.
- `auditoria` registra cada acción administrativa con el propietario como actor:
  `crear_producto`, `actualizar_producto` (con lo que cambió), `habilitar_producto`, `deshabilitar_producto`,
  `crear_categoria` y `actualizar_categoria`.
- Cada línea de pedido guarda nombre, **presentación**, cantidad, precios, descuentos e IVA del momento.
  Las cotizaciones emitidas guardan su copia (con presentación desde la 5.4). Por eso cambiar un producto
  no altera pedidos, cotizaciones emitidas, PDF ni comisiones.
- Un pedido de empresa creado desde una cotización aceptada usa los precios y condiciones de la cotización,
  no los del catálogo vigente.

## Cambios mientras se completa un formulario

- **Pedido a domicilio** (web, vendedor o Mauricio): el formulario envía el total que mostró.
  Si al confirmar el total vigente es otro, la base no crea el pedido y responde *"Los precios cambiaron…"*.
  El formulario recarga el catálogo y el total para revisarlos. Un producto deshabilitado se informa como
  *no disponible*. Reintentar un pedido ya creado devuelve el mismo pedido.
- **Cotización de Mauricio:** al emitir se envía el total visto. Si el catálogo cambió, no se emite y el
  editor recalcula para revisar.
- **Edición del producto:** si otra persona o pestaña lo cambió antes, se pide recargar (no se pisa el cambio).
  Reenviar los mismos valores no hace nada.

## Permisos

- **Interfaz:** *Portal › Productos* solo abre para el propietario.
- **API:** `/api/portal/productos`, `/api/portal/productos/[id]`, `/api/portal/productos/[id]/estado` y
  `/api/portal/categorias` exigen sesión de propietario.
- **Base:**
  - `crear_producto`, `actualizar_producto`, `cambiar_estado_producto` y `guardar_categoria` exigen `es_propietario()`.
  - Se retiraron los permisos de escritura directa sobre `productos`, `categorias_producto` y `cambios_precio_producto`
    para todos los roles de la API, incluido el antiguo rol de personal "admin". Toda modificación pasa por las
    funciones auditadas.
  - Clientes y vendedores solo leen productos habilitados y publicados en algún canal, y solo pueden pedir
    o cotizar los de su canal.

## Migración

`supabase/migrations/20261218000001_catalogo_productos.sql`. Es incremental y no reescribe pedidos,
cotizaciones ni comisiones. Lo único que cambia en los datos existentes:

- Crea las 3 categorías actuales.
- Convierte la columna de categoría a texto, con los mismos valores.
- Marca los productos existentes como disponibles para empresas, que es como funcionaban.

## Pruebas

- **Base de datos (`npm run db:test`, sección 10, `verificacion_productos.sql`):**
  - Permisos.
  - Creación idempotente y validaciones.
  - Edición con versión.
  - Historial y auditoría.
  - Canales.
  - Pedidos con el producto nuevo (web, vendedor y Mauricio atribuido).
  - Comisiones y carga.
  - Total mostrado.
  - Conservación del historial.
  - Bloqueo de eliminación.
  - Categorías y mínimo.
  - Stock.
  - Pedido de empresa desde cotización.
- **Unitarias (`tests/productos.test.ts`).**
- **De punta a punta (`supabase/e2e/productos.mjs`, dentro de `npm run e2e`):** lo mismo por URL, API y
  PostgREST, con capturas opcionales (`E2E_CAPTURAS=/carpeta`).
