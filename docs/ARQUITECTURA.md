# Arquitectura · Ríos de Manantiales

## Stack y por qué

| Pieza | Elección | Motivo |
|---|---|---|
| Sitio, portal y panel | Next.js + TypeScript + Tailwind | Un solo proyecto para las tres caras; páginas públicas rápidas (buen SEO) y API en el mismo servidor. |
| Base de datos, login y archivos | Supabase (Postgres) | Aislamiento por empresa con Row Level Security directamente en la base; login por correo; almacenamiento privado de PDF y XML. Plan gratuito suficiente al inicio. |
| Alojamiento | Netlify | Despliegue desde Git con soporte de Next.js, dominio riosdemanantiales.cl con HTTPS. El proceso de las 00:30 lo dispara n8n (no hay procesos permanentes en Next.js). |
| Correos | Resend (u otro SMTP) | Envío de cotizaciones y facturas desde @riosdemanantiales.cl. |
| Agente | API de Claude con herramientas | El modelo conversa y decide qué herramienta usar; los montos los calcula el servidor. |

## Cómo fluye una cotización

```
Cliente (burbuja de chat)
   │ mensaje
   ▼
API /agente (servidor) ── límites de uso, registro de conversación
   │
   ▼
Modelo de IA ── solo puede llamar herramientas:
   │   consultar_catalogo · validar_cobertura · cotizar · guardar_cotizacion
   │   enviar_cotizacion · aceptar_cotizacion · derivar_a_humano
   ▼
Motor determinista (src/lib/pricing/engine.ts)
   │   lee precios, tramos, cobertura y reglas DESDE LA BASE, nunca del chat
   ▼
Postgres: cotización + líneas + copia de reglas usadas (folio COT-AAAA-NNNNNN)
```

El modelo de IA **nunca** escribe montos: recibe el resultado del motor y lo explica.
El crédito a 30 días se lee de la ficha de la empresa (`empresas.credito_autorizado`), que solo puede cambiar el personal de la empresa.

## Estados independientes del pedido

| Eje | Estados |
|---|---|
| Pedido | confirmado → en_preparacion → completado / cancelado |
| Pago | pendiente → parcial → pagado · o crédito_autorizado |
| Despacho | por_programar → programado → en_ruta → entregado / fallido |
| Facturación | pendiente_facturacion → solicitada → emitida / fallida / rechazada / anulada |

## Garantías implementadas en la base de datos (Etapa 1)

- **Aislamiento:** cada cliente solo ve filas de su empresa (RLS). Verificado con pruebas.
- **Sin pedidos duplicados:** clave de idempotencia única + una cotización genera a lo más un pedido.
- **Sin facturas duplicadas:** clave de idempotencia única + a lo más una factura activa por pedido.
- **Factura emitida = folio SII real:** la base rechaza marcar "emitida" sin folio y fecha del proveedor.
- **Pagos:** un comprobante subido queda "por verificar"; marcar "verificado" exige un responsable de staff.
- **Coherencia de montos:** la base rechaza totales distintos de neto + IVA.
- **Versiones:** cada cambio genera una nueva versión del mismo folio; solo una versión vigente a la vez.
- **Historial:** cada cambio de precio queda registrado con su autor; la auditoría no se puede editar ni borrar.

## Etapas

1. **Base** — arquitectura, modelo de datos, seguridad, motor de precios y pruebas. ✅
2. **Sitio público y cotizador DEMO** — inicio, catálogo, cotizador conectado al motor, cobertura, preguntas frecuentes, contacto y WhatsApp. ✅
3. Agente de cotizaciones con herramientas, PDF y envío por correo.
3b. **Portal privado del propietario y cotizaciones formales** — Supabase Auth, RLS, directorio, PDF, revisiones. ✅ (ver docs/PORTAL.md)
4. Portal de clientes (cotizaciones, aceptación, pedidos, facturas, saldos).
5. Panel administrativo (catálogo, reglas, clientes, pagos, toma de conversaciones, indicadores).
6. Facturación: carga manual de documentos reales y luego integración con el proveedor.

## Etapa 2: sitio y cotizador

```
Navegador (React)                     Servidor (Next.js)
─────────────────                     ──────────────────
Cotizador / CotizadorRapido ──POST──▶ /api/cotizar
  envía: comuna, productos,             1. límite: 30 solicitudes/min por IP
  cantidades, frecuencia, fecha         2. Zod .strict(): rechaza campos extra
                                           (precio, total, descuento, crédito…)
                                        3. lee datos de obtenerFuente()  ── hoy: DEMO
                                        4. motor cotizar() (Etapa 1, sin cambios)
                                        5. quita reglasAplicadas (dato interno)
  ◀── total, IVA, fecha, vigencia ────
```

- El navegador **nunca calcula montos**: solo muestra lo que devuelve el servidor.
- El público nunca recibe crédito: `clienteConCreditoAutorizado` lo fija el servidor en `false`.
- `src/lib/datos/fuente.ts` es el único punto que decide de dónde salen los datos. Para pasar a Supabase
  se agregará otra implementación de `FuenteDatos` sin tocar páginas, API ni motor.
- `tests/demo.test.ts` verifica que los datos DEMO coincidan con `supabase/seed.sql`.
- Mientras el modo sea DEMO, el sitio muestra un aviso en todas las páginas y pide a los buscadores no indexarlo (`robots: noindex`).

| Ruta | Tipo | Contenido |
|---|---|---|
| `/` | estática | Propuesta, cotizador rápido, pasos, formatos, segmentos, suministro recurrente |
| `/catalogo` | estática | Productos con precio neto + IVA |
| `/cotizar` | dinámica | Cotizador completo, prellenado por `?bid-20=10&comuna=Santiago` |
| `/cobertura` | estática | comunas con reparto (36), despacho, anticipación y horario |
| `/preguntas-frecuentes` | estática | Solo respuestas respaldadas por la empresa |
| `/contacto` | estática | WhatsApp, teléfono, correos y datos legales |
| `/portal` | estática | Aviso: en desarrollo |
| `/api/cotizar` | POST | Cotización con el motor |
| `/api/disponibilidad` | GET | Primera fecha de entrega |

## Pedidos a domicilio y reparto (Etapa 4)

```
Visitante /domicilio ── POST /api/domicilio/pedidos ── crear_pedido_domicilio() [anon]
                                                       precios, despacho, IVA, fecha y límites EN LA BASE
Cliente /pedido/seguimiento#n&t ── consultar_pedido_publico / subir_comprobante (token, solo hash guardado)
Mauricio /portal/pedidos ── revisar_comprobante / confirmar_pedido_telefono / reprogramar / anular
n8n 00:30 America/Santiago ── POST /api/procesos/planificar (Bearer) ── ejecutar_planificacion_programada()
                                                       bloqueo + índices únicos → idempotente
Mauricio /portal/reparto ── rutas (manifiesto por vehículo y fecha), orden aproximado/manual/proveedor
Repartidor /reparto ── cerrar_parada() (clave de idempotencia; RLS solo sus rutas)
```

Detalle de operación, horario de Chile, mapas y costos: `docs/OPERACION.md`.
