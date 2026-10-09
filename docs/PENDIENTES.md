# Datos e integraciones pendientes

## Estado de cada parte (Etapa 2)

| Parte | Estado |
|---|---|
| Sitio público y cotizador | ✅ Funciona en modo DEMO, sin credenciales |
| Motor de cotizaciones | ✅ Funciona y está probado |
| Base de datos (migraciones) | ⚠️ Probada en Postgres local; **falta validarla en el entorno de la empresa / Supabase** |
| Asistente de cotización con IA | ❌ No implementado. La burbuja del sitio lo informa y ofrece cotizador y WhatsApp |
| Portal de clientes | ❌ No implementado. La página `/portal` lo informa |
| Facturación electrónica | ❌ No implementada. El sitio no la ofrece como servicio en línea |
| Guardado de cotizaciones, folio y PDF | ❌ Requiere base de datos. En DEMO la cotización es una simulación |
| Envío por correo | ❌ Requiere proveedor de correo |
| WhatsApp | ✅ Enlaces wa.me al +56 9 8500 6457 (sin integración de API) |


## Datos que faltan de la empresa

| Dato | Estado actual en el sistema | Dónde se cambia |
|---|---|---|
| Precios de bidones | ✅ **REALES**: 20 L $2.650 neto, 10 L $1.900 neto (08-10-2026) | Panel › Productos |
| Precios de dispensadores | **DEMO** (marcados `es_precio_demo`) | Panel › Productos |
| Días de reparto (¿sábados?) | **DEMO**: lunes a viernes (el cotizador rechaza sábados y domingos) | Panel › Reglas |
| Feriados sin reparto | Vacío | Panel › Reglas |
| Descuentos por volumen | Sin descuentos | Panel › Descuentos |
| Pedido mínimo | Sin mínimo | Panel › Reglas |
| ¿Bidón retornable con garantía o cobro por envase? | No considerado | Por definir |
| ¿Dispensadores en venta, arriendo o comodato? | Solo venta | Por definir |
| Redacción exacta de la dirección ("Burras") | "Manantiales 6083, Quinta Normal, Santiago" | Panel › Empresa |
| Límites del agente (unidades y monto sobre los que deriva a una persona) | 500 unidades por línea / $3.000.000 neto | Panel › Reglas |
| Certificaciones (resolución sanitaria, análisis) | No se publica ninguna | Entregar antecedentes |
| Logo en alta resolución (PNG transparente o SVG) | Se usa un recorte circular de la imagen recibida (`public/logo.png`) | Entregar archivo |

Antes de atender clientes reales: cargar los precios reales de los dispensadores y poner `permitir_precios_demo = false`.
Con eso el motor rechaza cualquier producto que aún tenga precio de demostración.

## Integraciones y credenciales

| Integración | Para qué | Requisito |
|---|---|---|
| Supabase | Base de datos, login, archivos | Crear proyecto y entregar URL + claves |
| Vercel | Publicar el sitio | Cuenta y acceso al DNS de riosdemanantiales.cl |
| API de Claude | Agente de cotizaciones | Cuenta en console.anthropic.com y clave de API |
| Correo (Resend u otro) | Enviar cotizaciones y facturas | Verificar el dominio con registros DNS |
| Facturación electrónica | Emitir facturas con folio SII | Indicar proveedor y si tiene API. Mientras tanto: carga manual de facturas reales |
| WhatsApp | Botón de contacto | Ya disponible con +56 9 8500 6457 (enlace wa.me, sin costo) |
| Pagos en línea | No aplica por ahora | La empresa cobra por transferencia y efectivo; staff verifica cada pago |

Nada se publicará ni se activarán cobros reales sin autorización.
