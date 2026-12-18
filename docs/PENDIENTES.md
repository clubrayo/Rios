# Datos e integraciones pendientes

## Estado de cada parte (Etapa 5)

| Parte | Estado |
|---|---|
| Sitio público y cotizador | ✅ Funciona en modo DEMO, sin credenciales |
| Motor de cotizaciones | ✅ Funciona y está probado |
| Base de datos (migraciones) | ⚠️ Probada en Postgres local y con Supabase Auth + PostgREST locales; **falta aplicarla en el proyecto Supabase de la empresa** |
| Portal privado de Mauricio | ✅ Implementado y probado. Requiere Supabase y asignar el rol (docs/PORTAL.md) |
| Cuentas de clientes y solicitudes formales | ✅ Implementado y probado. Requiere Supabase |
| Cotizaciones formales con folio, PDF, revisiones e historial | ✅ Implementado y probado |
| Envío por correo | ⚙️ Implementado con Resend; falta cuenta, dominio verificado y clave |
| Adjuntar PDF automáticamente en WhatsApp | ❌ Requiere API de WhatsApp Business. Hoy: compartir desde el celular o descargar y adjuntar |
| Correo de Mauricio para su cuenta | ✅ `mrios@riosdemanantiales.cl` (falta crear la cuenta y asignar el rol, docs/PORTAL.md) |
| Asistente de cotización con IA | ❌ No implementado. La burbuja del sitio lo informa y ofrece cotizador y WhatsApp |
| Facturación electrónica | ❌ No implementada. El sitio no la ofrece como servicio en línea |
| WhatsApp | ✅ Enlaces wa.me al +56 9 8500 6457 (sin integración de API) |
| Pedidos a domicilio sin cuenta, seguimiento y comprobantes | ✅ Implementado y probado. Requiere Supabase y `MODO_DATOS=supabase` |
| Confirmación (comprobante revisado o llamada), pagos, reprogramación, anulación | ✅ Implementado y probado |
| Proceso de las 00:30 | ✅ Implementado (endpoint protegido + flujo n8n). ⚙️ **Falta importarlo en n8n Cloud (digitalpyme.app.n8n.cloud)** y configurar el secreto |
| Planificación, manifiestos y portal del repartidor | ✅ Implementado y probado. Requiere cargar vehículos y repartidores |
| Orden de paradas por calles | ⚙️ Adaptador OpenRouteService listo; falta clave. Sin ella: orden aproximado (rotulado) o manual |
| Geocodificación automática | ⚙️ Mismo adaptador; sin clave: ubicación del cliente o coordenadas pegadas desde Google Maps |
| Interfaz para operadores (no propietario) | ❌ Los permisos existen en la base (`otorgar_permiso`), pero el portal es solo de Mauricio |
| Notificaciones al cliente (WhatsApp/correo al confirmar) | ❌ No implementadas: Mauricio confirma por teléfono |
| Administración de productos y precios (Etapa 5.4) | ✅ Implementado y probado (18-12-2026, docs/PRODUCTOS.md). Requiere aplicar la migración `20261218000001` |
| Descuento automático de stock | ❌ No implementado por decisión del 18-12-2026: el stock se ajusta a mano y el sistema solo impide vender por sobre lo disponible |
| Pedidos de Mauricio con "Venta atribuida a" (Etapa 5.3) | ✅ Implementado y probado (14-12-2026, docs/VENTAS.md). Requiere aplicar la migración `20261214000001` |
| Pedidos de empresa desde cotizaciones aceptadas | ✅ Implementado y probado (11-12-2026, docs/OPERACION.md). Requiere aplicar la migración `20261211000002` |
| Cambio de fecha a hoy desde el portal | ✅ Implementado y probado (11-12-2026). Requiere aplicar la migración `20261211000001` |
| Vendedores y comisiones | ✅ Implementado y probado (Etapa 5, docs/VENTAS.md). Requiere aplicar la migración y habilitar las cuentas |
| Pago de comisiones (liquidación) | ❌ No implementado: el módulo calcula y registra; el pago se hace fuera del sistema |


## Datos de la empresa

Recibidos el 26-10-2026 y ya cargados (semilla + migración `20261026000002_datos_comerciales_hogar.sql`):

| Dato | En el sistema | Dónde se cambia |
|---|---|---|
| Recarga 20 L | ✅ Empresas $2.500 + IVA · domicilio $2.500 (IVA incluido) | Portal › Productos |
| Recarga 10 L | ✅ Empresas $1.600 + IVA · domicilio $1.600 (IVA incluido) | Portal › Productos |
| Envase | ✅ Retornable: recambio obligatorio o compra del envase nuevo; sin garantía. Envase nuevo 20 L: domicilio $2.600 (recarga + envase = $5.100), empresas $2.500 + IVA. 10 L: domicilio $2.100 (= $3.700), empresas $2.100 + IVA | Portal › Productos |
| Pedido mínimo | ✅ 4 bidones a domicilio y 10 para empresas, de cualquier formato (los dispensadores no cuentan) | Portal › Operación |
| Despacho con pago pendiente (efectivo al entregar) | ✅ Sí, a domicilio | Portal › Operación |
| Días y horario de reparto | ✅ L-V 08:30-17:30; sin sábados, domingos ni feriados (03-11-2026) | Portal › Operación |
| Feriados | ✅ Nacionales de Chile del resto de 2026 y de 2027 (21 fechas). **Agregar los de 2028 a fin de 2027** | Portal › Operación › Feriados |
| Atención telefónica | ✅ L-V 08:30-17:30 (03-11-2026) | Portal › Operación |
| Vendedores | ✅ Cristian Lizama (`clizamar11@gmail.com`) y Claudia Godoy (`claudiaa.godooy.123@gmail.com`). ⚙️ **Falta que creen su cuenta y habilitarlos** (docs/VENTAS.md) | Portal › Ventas |
| Comisión | ✅ 20 % sobre el total sin IVA (03-11-2026). ❓ Revisar con Mauricio cuándo se considera ganada (hoy: entregado y pagado completo) | Portal › Ventas |
| Vehículo | ✅ 1 vehículo, capacidad 120 bidones de 20 L. ❓ **Falta el repartidor** (nombre y correo de su cuenta) | Portal › Flota |
| Punto de salida | ✅ Manantiales 6059, Quinta Normal. ❓ **Faltan las coordenadas** (o activar OpenRouteService) | Portal › Operación |
| Mapas | ✅ OpenRouteService elegido. ❓ **Falta crear la clave** | `.env` / Netlify |
| n8n | ✅ n8n Cloud `digitalpyme.app.n8n.cloud`. ❓ **Falta importar el flujo** | docs/OPERACION.md |
| Cuenta de Mauricio | ✅ `mrios@riosdemanantiales.cl` | docs/PORTAL.md |
| Datos bancarios | ✅ BancoEstado, cuenta corriente 5070112215, Agua Purificada Ríos de Manantiales SpA, RUT 77.169.576-0, mrios@riosdemanantiales.cl | Portal › Configuración |
| Comunas con reparto | ✅ 36 comunas con despacho sin costo; las otras 16 de la RM quedan sin cobertura | Portal › Operación › Cobertura |

Todavía pendientes:

| Dato | Estado actual | Dónde se cambia |
|---|---|---|
| Precios de dispensadores | **DEMO** (marcados `es_precio_demo`); sin precio a domicilio | Portal › Productos |
| ¿Dispensadores en venta, arriendo o comodato? | Solo venta | Por definir |
| ¿Un pedido de empresa solo con dispensadores exige el mínimo de 10 bidones? | Hoy no lo exige | Por definir |
| Espacio de carga del bidón de 10 L en el vehículo | Cuenta como 1 (igual que uno de 20 L) | Portal › Productos (campo “Carga”) |
| Envases en cotizaciones de empresas | El precio está cargado, pero la cotización formal aún no incluye la compra de envases | Desarrollo pendiente |
| Redacción exacta de la dirección ("Burras") | "Manantiales 6083, Quinta Normal, Santiago" | Portal › Configuración |
| Descuentos por volumen | Sin descuentos | Por definir |
| Límites del agente (unidades y monto sobre los que deriva a una persona) | 500 unidades por línea / $3.000.000 neto | Configuración |
| Certificaciones (resolución sanitaria, análisis) | No se publica ninguna | Entregar antecedentes |
| Logo en alta resolución (PNG transparente o SVG) | Se usa un recorte circular de la imagen recibida (`public/logo.png`) | Entregar archivo |

Antes de atender clientes reales: cargar los precios reales de los dispensadores y poner `permitir_precios_demo = false`.
Con eso el motor rechaza cualquier producto que aún tenga precio de demostración.

## Integraciones y credenciales

| Integración | Para qué | Requisito |
|---|---|---|
| Supabase | Base de datos, login, archivos | Crear proyecto y entregar URL + claves |
| Netlify | Publicar el sitio | Cuenta y acceso al DNS de riosdemanantiales.cl |
| n8n | Proceso diario de las 00:30 | URL de tu n8n e importar `infra/n8n/planificacion-0030.json` |
| OpenRouteService (opcional) | Geocodificar y ordenar rutas por calles | Clave gratuita en openrouteservice.org; confirmar condiciones de uso comercial |
| API de Claude | Agente de cotizaciones | Cuenta en console.anthropic.com y clave de API |
| Correo (Resend u otro) | Enviar cotizaciones y facturas | Verificar el dominio con registros DNS |
| Facturación electrónica | Emitir facturas con folio SII | Indicar proveedor y si tiene API. Mientras tanto: carga manual de facturas reales |
| WhatsApp | Botón de contacto | Ya disponible con +56 9 8500 6457 (enlace wa.me, sin costo) |
| Pagos en línea | No aplica por ahora | La empresa cobra por transferencia y efectivo; staff verifica cada pago |

Nada se publicará ni se activarán cobros reales sin autorización.
