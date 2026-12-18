# Ríos de Manantiales · Plataforma de venta a empresas

Sitio comercial, portal de clientes, panel administrativo y agente de cotizaciones de
**AGUA PURIFICADA RIOS DE MANANTIALES SPA** (RUT 77.169.576-0).

**Estado: Etapa 4.** Sitio público con cotizador referencial, **pedidos a domicilio sin cuenta** (`/domicilio`),
cuentas de clientes, **portal privado de Mauricio** (clientes, cotizaciones formales en PDF, pedidos, comprobantes,
planificación de reparto, manifiestos, calendario y flota) y **portal del repartidor** (`/reparto`, para celular).
Requiere Supabase (ver `docs/PORTAL.md`, `docs/OPERACION.md`, `docs/VENTAS.md` y `docs/PRODUCTOS.md`).
El asistente con IA y la facturación electrónica **aún no están operativos**. Ver `docs/PENDIENTES.md`.

## Puesta en marcha

Requisitos: Node 20.19+ o 22.12+ (recomendado 22 o 24 LTS). Sin `.env.local` el sitio funciona en modo DEMO;
para cuentas y portal, configura Supabase y la cuenta de Mauricio según `docs/PORTAL.md`.

```bash
npm ci
npm run dev          # http://localhost:3000
```

Verificaciones:

```bash
npm test             # pruebas: motor, RUT, cotizador, cotización formal, PDF, acceso, correo
npm run typecheck
npm run build        # compilación de producción
npm start            # sirve la compilación en http://localhost:3000
npm run db:test      # opcional: migraciones + RLS en un Postgres local (requiere PostgreSQL 15+)
npm run e2e          # opcional (Linux/WSL): pila Supabase local + app; ver supabase/e2e/README.md
                     # (requiere `npm run build` antes)
```

Para agregar paquetes usa npm 11 (`npx npm@11 install <paquete>`); ver `docs/DEPENDENCIAS.md`.

## Estructura

```
src/app/(sitio)/        sitio público, ingreso, registro y cuenta del cliente
src/app/(sitio)/domicilio   landing de pedidos a domicilio; /pedido/seguimiento: seguimiento del cliente
src/app/portal/         portal privado del propietario (incluye pedidos, reparto, operación, flota)
src/app/reparto/        portal del repartidor (sus rutas y cierres)
src/app/api/            API pública, de cuenta y del portal (protegida)
src/proxy.ts            renovación de sesión y redirección al ingreso
src/components/         sitio, cotizadores, cuenta y portal
src/lib/auth/           decisión de acceso y guardias de servidor
src/lib/portal/         acceso a datos del portal y servicio de cotizaciones
src/lib/cotizacion-formal/  esquema del borrador, cálculo con el motor, datos faltantes, copia inmutable
src/lib/domicilio/      pedidos a domicilio: cálculo, calendario, horario de atención, esquemas, servicio
src/lib/reparto/        manifiesto, rutas, cierres, proceso programado, adaptador de mapas (OpenRouteService)
src/lib/pdf/            PDF de cotización y de manifiesto
src/lib/correo/         proveedor de correo configurable (Resend)
src/lib/pricing/        motor determinista de cotizaciones (Etapa 1)
src/lib/cotizador/      validación de entrada y conexión del sitio con el motor
src/lib/datos/          origen de datos del sitio público: DEMO o Supabase
src/lib/chile/          RUT, comunas de la RM, fechas en hora de Chile
supabase/               migraciones, semilla y verificación de base de datos
infra/                  flujo n8n de las 00:30 y alternativas (pg_cron, Netlify)
tests/                  pruebas
docs/                   arquitectura, dependencias, pendientes
```

## Qué funciona, qué es demo y qué falta

| | |
|---|---|
| ✅ Funciona y está probado | Sitio en celular y escritorio, cotizador con IVA, cobertura de 36 comunas con reparto (lista real del 26-10-2026), 24 h de anticipación, horario 08–17, vigencia 15 días, rechazo de campos manipulados, límite de solicitudes, enlaces de WhatsApp |
| ✅ Precios reales (26-10-2026) | Empresas: recarga 20 L $2.500 + IVA, 10 L $1.600 + IVA. Domicilio (IVA incluido): 20 L $2.500, 10 L $1.600; envase nuevo $2.600 / $2.100. Mínimos: 10 bidones empresas, 4 a domicilio |
| ✅ Funciona y está probado (Supabase local) | Pedidos a domicilio sin cuenta, comprobantes privados en revisión, confirmación telefónica, calendario configurable, planificación idempotente con registro, manifiesto en PDF, portal del repartidor con cierres sin duplicados |
| ✅ Horarios reales | Atención y reparto L-V 08:30-17:30, sin sábados, domingos ni feriados (03-11-2026); feriados de Chile 2026-2027 |
| ✅ Funciona y está probado (Supabase local) | Vendedores con portal propio (`/ventas`), pedidos atribuidos desde la sesión, comisión del 20 % sobre el total sin IVA (estimada / ganada / anulada con historial), tablero por período y vista de Mauricio (docs/VENTAS.md). Mauricio ingresa pedidos como venta propia o atribuidos a un vendedor activo (Etapa 5.3) |
| ✅ Funciona y está probado (Supabase local) | Portal › Productos: catálogo con categorías, canales (empresas / domicilio), precios neto y con IVA, envases, carga, stock manual, historial de precios y auditoría; los cambios no alteran pedidos, cotizaciones ni comisiones (Etapa 5.4, docs/PRODUCTOS.md) |
| ⚠️ Datos de demostración | Precios de dispensadores |
| ⚠️ Orden de paradas | Aproximado (línea recta) o manual, rotulado como tal; por calles solo con OpenRouteService configurado |
| ✅ Funciona y está probado (Supabase local) | Registro e ingreso, portal exclusivo del propietario, directorio con búsqueda por RUT, contactos sin cuenta, cotizaciones con folio, PDF, revisiones, historial |
| ⚠️ Sin validar en tu entorno | Migraciones en tu proyecto Supabase (probadas con Postgres, Supabase Auth y PostgREST locales) |
| 🔌 Requiere configuración | Supabase y cuenta de Mauricio; secreto y programación de las 00:30 (n8n); flota; correo (Resend) y mapas (ORS) opcionales |
| ❌ No operativo | Asistente con IA, adjuntar automáticamente por WhatsApp (API de WhatsApp Business), facturación electrónica |
