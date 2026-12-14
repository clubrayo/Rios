# Pedidos a domicilio y reparto (Etapa 4)

## Qué hace

| Quién | Puede | No puede |
|---|---|---|
| **Visitante** | Pedir en `/domicilio` sin cuenta, ver el total calculado por el servidor, seguir su pedido con su enlace privado y adjuntar el comprobante | Ver pedidos ajenos, comprobantes o manifiestos; confirmar o aprobar pagos |
| **Mauricio** (`/portal`) | Revisar comprobantes, confirmar por teléfono, registrar pagos, reprogramar, anular, ubicar direcciones, planificar, armar y reordenar rutas, iniciar y cerrar repartos, corregir cierres, configurar calendario, horarios, productos, cobertura y flota | Borrar historial de pedidos o intentos de entrega |
| **Repartidor** (`/reparto`, celular) | Ver solo sus rutas y paradas, abrir Google Maps o Waze, llamar, cerrar cada parada como ENTREGADO, NO_ENTREGADO o CAMBIO_DE_FECHA, descargar su manifiesto | Ver otras rutas, entrar al portal, anular, corregir cierres, marcar ENTREGADO dos veces |

## Instalación (sobre la Etapa 3 ya aplicada)

1. **Migración incremental.** `supabase db push` aplica solo `20261021000001_pedidos_domicilio.sql` (las tres anteriores ya registradas no se repiten). No modifica ni borra datos existentes.
2. **Variables** (Netlify › Site configuration › Environment variables, y `.env.local` para pruebas):
   - `MODO_DATOS=supabase` (con `demo`, `/domicilio` muestra precios y total pero no guarda pedidos: ofrece WhatsApp).
   - `PROCESO_PLANIFICACION_SECRETO`: texto aleatorio de 32+ caracteres, p. ej. `openssl rand -hex 32`.
   - Opcionales: `MAPAS_PROVEEDOR=ors`, `ORS_API_KEY`, `REPARTO_MINUTOS_POR_PARADA`.
3. **Secreto en la base** (editor SQL; el mismo valor de la variable — la base guarda solo su hash):
   ```sql
   select configurar_secreto_proceso('EL_MISMO_SECRETO');
   ```
4. **Configurar la operación** en *Portal › Operación*: días de reparto, feriados, horario de atención telefónica, medios de pago, capacidad diaria, punto de salida. Marca “calendario confirmado” cuando los días sean los reales.
5. **Flota** en *Portal › Flota*: crea cada repartidor; él se registra en `/registro` con su correo y tú vinculas su cuenta. Crea los vehículos con su capacidad y repartidor habitual.
6. **Programar el proceso de las 00:30** (abajo).

Permisos para otra persona (opcional, solo SQL): `select otorgar_permiso('correo', 'revisar_pagos');` — permisos: `revisar_pagos`, `confirmar_pedidos`, `planificar_rutas`, `corregir_entregas`. La base ya los respeta; la interfaz para operadores distintos de Mauricio queda pendiente (hoy el portal es solo del propietario).

## Precios, envases y mínimos (26-10-2026)

| | Empresas (cotizador y cotizaciones) | Domicilio (`/domicilio`) |
|---|---|---|
| Recarga 20 L | $2.500 + IVA | $2.500, IVA incluido |
| Envase nuevo 20 L | $2.500 + IVA | $2.600 (recarga + envase = $5.100) |
| Recarga 10 L | $1.600 + IVA | $1.600, IVA incluido |
| Envase nuevo 10 L | $2.100 + IVA | $2.100 (recarga + envase = $3.700) |
| Mínimo | 10 bidones de cualquier formato | 4 bidones de cualquier formato |

- El envase es **retornable con recambio obligatorio**: el cliente entrega un envase vacío por cada bidón o compra el envase nuevo. No hay garantía. El formulario pregunta cuántos envases vacíos tiene para cambiar (por defecto, todos).
- A domicilio el total es el precio final; el pedido guarda además el desglose neto/IVA (neto = total / 1,19, redondeado) para la contabilidad. Los pedidos anteriores a este cambio (si los hubiera) conservan sus montos netos + IVA.
- Los dispensadores no cuentan para el mínimo y, mientras no tengan precio a domicilio, aparecen como “precio por confirmar”.
- La cotización formal de empresas aún no incluye la compra de envases (pendiente).

## Calendario

- **Atención y reparto: lunes a viernes de 08:30 a 17:30** (America/Santiago). Sin atención ni reparto sábados, domingos ni feriados, aunque el feriado caiga entre lunes y viernes (cambio del 03-11-2026, migración `20261103000002_horario_lunes_viernes.sql`; se eliminó el horario del sábado).
- Si un pedido queda listo (24 h de anticipación) después de las 17:30 de un día, pasa al siguiente día operativo: un pedido del viernes después de las 17:30 o del sábado se entrega desde el lunes, o desde el martes si el lunes es feriado.
- Fuera del horario, el formulario (público y de vendedores) y la confirmación avisan: *“Estamos fuera de nuestro horario de atención (lunes a viernes de 08:30 a 17:30). Tu pedido será atendido el siguiente día hábil, …, a partir de las 08:30.”*
- El selector de fechas solo ofrece días operativos y la base rechaza cualquier otra fecha (formulario, vendedores, cambios de fecha).
- Una entrega fallida (NO_ENTREGADO) se reagenda para el siguiente día operativo: si falla un viernes y el lunes es feriado, queda para el martes.
- **Cambio de fecha a hoy (repartidor ya en ruta)**: *Cambiar fecha* en un pedido solicitado acepta hoy si todavía alcanza a entregarse. El margen lo define *Operación › Anticipación para cambiar un pedido a hoy (horas)*: deben quedar esas horas antes de la hora de término del reparto de hoy (0 = hasta la hora de término; p. ej. 17:30 los viernes). Una fecha pasada, un día sin reparto o un feriado se rechaza con el motivo. Las fechas futuras siguen las reglas normales de capacidad y días de reserva. Los pedidos de clientes no cambian: siguen con la *Anticipación mínima (horas)*. Si el pedido ya estaba en una ruta, se retira de ella y hay que agregarlo a la ruta de hoy con *Agregar a una ruta*. Pruebas: `supabase/tests/verificacion_cambio_fecha.sql` (fechas fijas).
- **Pedidos ya agendados en un día que dejó de ser operativo** (p. ej. sábados): no se cambian solos. Aparecen en *Portal › Pedidos* (y en el inicio) para que Mauricio los revise y use *Cambiar fecha*. Consulta SQL equivalente: `select * from pedidos_fecha_no_operativa();` (con la sesión de Mauricio).
- Feriados: están cargados los nacionales del resto de 2026 y de 2027 (incluidos los que la ley traslada a lunes). **Agrega los de 2028 a fines de 2027** en *Operación › Feriados*, o cualquier feriado nuevo que se decrete.
- Los días de reparto se derivan del horario por día (no hay dos configuraciones que puedan contradecirse).

## Flota

- Vehículo cargado: “Vehículo de reparto 1”, capacidad 120 (en bidones de 20 L). **Falta asignarle un repartidor**: sin repartidor, el proceso de las 00:30 no le asigna pedidos (y lo informa en el registro de la ejecución).
- El bidón de 10 L ocupa por ahora lo mismo que uno de 20 L (“Carga” = 1); ajústalo en Productos si corresponde.

## Cobertura de reparto

36 comunas con reparto y despacho sin costo (informadas el 26-10-2026): Buin, Cerrillos, Cerro Navia, Colina, Conchalí, Estación Central, Huechuraba, Independencia, La Cisterna, La Florida, La Granja, La Reina, Lampa, Las Condes, Lo Barnechea, Lo Espejo, Lo Prado, Macul, Maipú, María Pinto, Ñuñoa, Padre Hurtado, Pedro Aguirre Cerda, Peñaflor, Peñalolén, Providencia, Pudahuel, Puente Alto, Quilicura, Quinta Normal, Recoleta, Renca, San Bernardo, San Miguel, Santiago y Vitacura.

Las otras 16 comunas de la Región Metropolitana quedan registradas **sin cobertura**: el formulario no las ofrece y la base rechaza pedidos y cotizaciones para ellas. En una base que ya tenía la semilla, la migración `20261026000001_cobertura_reparto.sql` aplica este cambio (no borra comunas, no cambia costos ni pedidos existentes, y queda en la auditoría). Para agregar o quitar comunas después: *Portal › Operación › Cobertura*.

## Ciclo de un pedido

Los ejes son independientes:

| Eje | Valores |
|---|---|
| Estado operativo | `SOLICITADO`, `ENTREGADO`, `ANULADO`, `CAMBIO_DE_FECHA`, `NO_ENTREGADO` (los dos últimos quedan como evento e intento; el pedido vuelve a `SOLICITADO` con la nueva fecha) |
| Confirmación | `pendiente` / `confirmado` (por `comprobante` o `telefono`) |
| Pago | `pendiente`, `en_revision`, `pagado`, `rechazado` |
| Planificación | sin asignar / en ruta (planificada, en reparto, cerrada) |

1. El cliente envía el formulario → `SOLICITADO`, **pendiente de confirmación**. Recibe número y enlace de seguimiento (`/pedido/seguimiento#n=…&t=…`; el token va en el fragmento y la base guarda solo su hash). Si es fuera del horario de atención configurado, se le dice cuándo lo llamarán.
2. **Confirmación A (comprobante):** el cliente lo adjunta en el seguimiento → pago `en_revision`, **sigue sin confirmar**. Mauricio abre el archivo (privado) y lo **aprueba indicando el monto verificado** → confirmado y pagado (o pago parcial). Rechazar exige motivo.
3. **Confirmación B (teléfono):** Mauricio registra con quién habló → confirmado; el pago sigue su propio estado (p. ej. efectivo al entregar).
4. **Proceso 00:30** (o “Planificar ahora”): toma los pedidos **confirmados** de la fecha (incluidos los reprogramados), excluye anulados, entregados y no confirmados (y, si así se configura, los de pago pendiente), y los asigna a vehículos activos con repartidor según comuna y capacidad. Un manifiesto por vehículo y fecha.
5. Mauricio revisa, reordena, mueve paradas, asigna repartidor e **inicia el reparto**. Solo entonces el repartidor puede cerrar paradas.
6. Cierres: ENTREGADO (fecha y hora real, repartidor, quién recibió), NO_ENTREGADO (motivo; pasa al **siguiente día operativo** del calendario), CAMBIO_DE_FECHA (motivo y fecha validada). Cada intento se conserva.

**Confirmados después de las 00:30:** aparecen en *Reparto › Confirmados pendientes de asignación* de esa fecha. Se agregan a una ruta (incluso en reparto) o se cambia su fecha desde el pedido; ambas acciones quedan en el historial. Volver a planificar también los toma (solo agrega a rutas aún no iniciadas).

**Sin duplicados:** un pedido tiene a lo más una parada pendiente (índice único en la base) y cada vehículo una ruta por fecha. Las ejecuciones simultáneas se excluyen con un bloqueo; la que llega segunda queda registrada como “omitida”.

**Sin conexión en el celular:** el cierre queda “pendiente de envío” en el teléfono y se reintenta con la misma clave; la base lo reconoce y no lo duplica. El éxito solo se muestra cuando el servidor lo guardó.

**Correcciones:** solo Mauricio (o `corregir_entregas`) revierte un cierre, con motivo. El intento revertido se conserva y la corrección queda en el historial con su autor.

## Pedidos de empresa (cotizaciones aceptadas)

Migración `20261211000002_pedidos_empresa_desde_cotizacion.sql`.

- Al marcar una cotización emitida o enviada como **Aceptada**, se crea su pedido de reparto en *Pedidos* (origen **Empresa**, número `PD-…`), en la fecha que indicó la cotización. Queda **confirmado** (la aceptación cuenta como confirmación), así que entra a la planificación de las 00:30, a las rutas y al manifiesto igual que un pedido a domicilio. También acepta *Cambiar fecha* (incluido el cambio a hoy), anular y cierre de entrega.
- Toma de la cotización: cliente, contacto, teléfono, dirección y comuna, líneas (precio neto), descuento, despacho, IVA y total, condición de pago y observaciones. Medio de pago registrado: transferencia; la condición pactada se ve en el detalle del pedido. No genera comisión.
- **Queda por programar** (no se crea el pedido) si la cotización no indicó fecha, si la fecha ya pasó o no es día de reparto, si falta dirección o teléfono, o si la comuna no tiene reparto activo. Aparece en *Portal › Pedidos › Cotizaciones de empresa aceptadas por programar* (y en el inicio) con el motivo; Mauricio indica la fecha y completa lo que falte, también desde la página de la cotización.
- Una cotización genera un solo pedido: no se duplica aunque se reintente. El historial de la cotización registra *Pedido de reparto creado* o *pedido por programar*.
- Los pedidos de la tabla antigua `pedidos` (modelo inicial de empresas) no se usan para el reparto.
- Pruebas: `supabase/tests/verificacion_empresa.sql`.

## Proceso de las 00:30 y el horario de Chile

Chile continental cambia entre UTC-4 (invierno) y UTC-3 (verano) en fechas que el gobierno puede modificar por decreto. Por eso el proceso **no usa una hora UTC fija**:

El flujo se ejecuta **todos los días** a las 00:30. Si la fecha que procesa no es operativa (sábado, domingo o feriado), la base registra la ejecución como *omitida* con el motivo (“Día no operativo: …”) y termina sin crear rutas ni asignar pedidos. Lo mismo vale para *Planificar ahora* en el portal.

### Opción recomendada: n8n Cloud (`digitalpyme.app.n8n.cloud`)

1. En `https://digitalpyme.app.n8n.cloud`: *Workflows › Import from file* › `infra/n8n/planificacion-0030.json`.
2. *Credentials › Add credential › Header Auth*: nombre `Authorization`, valor `Bearer EL_SECRETO` (el mismo de `PROCESO_PLANIFICACION_SECRETO`). Asígnala al nodo “Planificar reparto de hoy”.
3. Revisa la URL del nodo: `https://riosdemanantiales.cl/api/procesos/planificar` (o la URL de Netlify mientras el dominio no apunte al sitio).
4. Zona horaria: el flujo trae `settings.timezone = America/Santiago` (*Workflow settings › Timezone*). En n8n Cloud la zona de la instancia se ve en *Admin panel › Manage › Timezone*; no hace falta `GENERIC_TIMEZONE` (eso es para n8n instalado en un servidor propio). n8n Cloud mantiene actualizada la base de zonas horarias, que recoge los cambios de horario de Chile.
5. Activa el flujo. Los reintentos (3) son seguros porque el proceso es idempotente.

Para probarlo sin esperar: `curl -X POST -H "Authorization: Bearer EL_SECRETO" -H "content-type: application/json" -d '{"fecha":"2026-10-28"}' https://riosdemanantiales.cl/api/procesos/planificar`.

### Alternativas sin n8n

| Opción | Archivo | Cómo maneja el horario |
|---|---|---|
| pg_cron en Supabase | `infra/alternativas/pg_cron.sql` | Dos horarios UTC (03:30 y 04:30); solo actúa el que cae a las 00:xx en Santiago |
| Netlify Scheduled Function | `infra/alternativas/netlify-planificacion.mjs` | Igual, en un solo horario `30 3,4 * * *`; límite de 30 s por ejecución |

No se usa un proceso permanente dentro de Next.js: el endpoint se ejecuta solo cuando lo llaman.

### Autenticación del proceso

- `POST /api/procesos/planificar` exige `Authorization: Bearer <secreto>` (comparación en tiempo constante) y la base vuelve a verificar el hash.
- n8n también puede llamar directo a Supabase: `POST <SUPABASE_URL>/rest/v1/rpc/ejecutar_planificacion_programada` con `apikey: <anon>` y cuerpo `{"p_secreto":"…"}`.
- Cada ejecución queda en *Reparto › Últimas ejecuciones* (automática/manual, asignados, sin vehículo, sin confirmar, observaciones y errores).

## Mapas, geocodificación y rutas

**Sin proveedor (configuración actual):**
- Ubicación: la que comparte el cliente desde su celular (validada dentro de la RM) o la que Mauricio pega desde Google Maps (`-33.43, -70.69`). Las direcciones sin ubicar o “no localizables” quedan marcadas en rojo en el listado, el manifiesto y el PDF; nunca se ocultan.
- Orden: **aproximado** — vecino más cercano en línea recta desde el punto de salida. El sistema lo rotula así y **no lo presenta como ruta óptima**. Mauricio puede reordenar a mano (↑↓) y mover paradas entre rutas.
- Navegación: botones de Google Maps y Waze por parada (enlaces gratuitos, sin clave).

**Con proveedor (`MAPAS_PROVEEDOR=ors`):** OpenRouteService (elegido por la empresa el 26-10-2026).

Para activarlo: crea una cuenta en `https://openrouteservice.org/dev/#/signup`, genera un token (*Dashboard › Tokens*, plan gratuito) y define en Netlify `MAPAS_PROVEEDOR=ors` y `ORS_API_KEY=<token>`. Luego carga las coordenadas del punto de salida (Manantiales 6059) en *Operación* y usa “Calcular orden por calles” en cada ruta.
- *Geocodificar* (botón en el pedido): busca la dirección; si la coincidencia es imprecisa (solo comuna) o cae fuera de la RM, la marca “no localizable” para revisión.
- *Calcular orden por calles* (botón en la ruta): optimización VROOM con punto de salida y regreso, capacidad del vehículo, carga de cada pedido y ventana de reparto (hora de inicio y término configuradas). Devuelve distancia y duración estimadas; el manifiesto lo rotula “calculado por el servicio de rutas”. Paradas sin ubicación o que no caben quedan al final con aviso.

| Servicio | Uso aquí | Límites / costos (verificar al contratar) |
|---|---|---|
| OpenRouteService (plan gratuito) | Geocodificación + optimización | Aprox. 1.000 geocodificaciones/día, 500 optimizaciones/día, hasta 50 paradas por solicitud. Uso comercial y planes pagados: consultar a HeiGIT (openrouteservice.org/plans) |
| Google Maps Platform | Alternativa de mayor precisión en direcciones chilenas | Requiere cuenta de facturación. Geocoding y Routes: cuota gratuita mensual por SKU y luego pago por uso; Route Optimization es un SKU de mayor precio. Adaptador no implementado |
| Mapbox | Alternativa | Optimization API con cuota gratuita mensual; adaptador no implementado |

Con el volumen esperado (decenas de pedidos diarios) el plan gratuito de ORS alcanza, pero conviene confirmar sus condiciones de uso comercial antes de depender de él.

## Manifiesto

Portal (*Reparto › ruta*) y celular del repartidor; PDF para ver o descargar, generado en cada solicitud y sin enlaces públicos. Incluye fecha, número `R-AAAAMMDD-NN`, vehículo, repartidor, orden de paradas, número de pedido, solicitante y destinatario, dirección, referencias, teléfonos, productos, envases a retirar, situación del pago y monto por cobrar, instrucciones, observaciones, resultado de cada entrega y resumen de carga. Dice en el encabezado, en cada página y en sus metadatos: **“Documento operativo interno de reparto. No es una factura ni una guía de despacho tributaria.”**

## Seguridad

- RLS en todas las tablas nuevas. El visitante no lee pedidos, líneas, comprobantes, eventos, rutas, paradas ni intentos; solo usa funciones públicas que calculan y validan todo en la base.
- Los comprobantes viven en una tabla privada (no en un bucket público), se validan por firma de archivo (JPG/PNG/WEBP/PDF, ≤ 4 MB) y se sirven con `no-store` y `nosniff` solo a quien tiene `revisar_pagos`.
- Anti-abuso del formulario: clave de idempotencia por envío, campo trampa, tiempo mínimo de llenado, límite por IP, límite de pedidos sin confirmar por teléfono y límite global por minuto en la base.
- El rol de repartidor no se obtiene registrándose: Mauricio vincula la cuenta. Desactivarlo le quita el acceso al instante.
- La aplicación sigue sin usar la clave `service_role`.

## Pruebas

| Comando | Qué cubre |
|---|---|
| `npm test` | Cálculo (paridad con SQL, IVA, envases, mínimos), calendario (feriado, día no operativo, días extra), horario de atención, esquemas, manifiesto, PDF, adaptador de mapas con respuestas simuladas, secreto del proceso, destino por rol |
| `npm run db:test` | Funciones y RLS en Postgres: solicitante ≠ destinatario, comprobante pendiente de revisión, confirmación telefónica, exclusión de no confirmados, planificación repetida sin duplicados, cambio de fecha, entrega fallida antes de feriado y día no operativo, cierre y permisos del repartidor, confirmados después de planificar |
| `npm run e2e` | Lo mismo de punta a punta con la app compilada, Supabase Auth y PostgREST: formulario, seguimiento, carga de comprobante, planificación simultánea, portal del repartidor, PDF |
