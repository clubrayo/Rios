# Ríos de Manantiales · Plataforma de venta a empresas

Sitio comercial, portal de clientes, panel administrativo y agente de cotizaciones de
**AGUA PURIFICADA RIOS DE MANANTIALES SPA** (RUT 77.169.576-0).

**Estado: Etapa 2.** Sitio responsive y cotizador conectado al motor, en **modo DEMO** (sin credenciales externas).
El asistente con IA, el portal de clientes y la facturación **aún no están operativos**. Ver `docs/PENDIENTES.md`.

## Puesta en marcha

Requisitos: Node 20.19+ o 22.12+ (recomendado 22 o 24 LTS). No se necesita `.env.local` para el modo DEMO.

```bash
npm ci
npm run dev          # http://localhost:3000
```

Verificaciones:

```bash
npm test             # 55 pruebas: motor, RUT, cotizador, datos DEMO, formato
npm run typecheck
npm run build        # compilación de producción
npm start            # sirve la compilación en http://localhost:3000
npm run db:test      # opcional: migraciones en un Postgres local (requiere PostgreSQL 15+)
```

Para agregar paquetes usa npm 11 (`npx npm@11 install <paquete>`); ver `docs/DEPENDENCIAS.md`.

## Estructura

```
src/app/                páginas (inicio, catálogo, cotizar, cobertura, preguntas, contacto, portal) y API
src/components/         encabezado, pie, aviso DEMO, burbuja de ayuda, cotizadores
src/lib/pricing/        motor determinista de cotizaciones (Etapa 1)
src/lib/cotizador/      validación de entrada y conexión del sitio con el motor
src/lib/datos/          origen de datos: hoy solo DEMO
src/lib/chile/          RUT, comunas de la RM, fechas en hora de Chile
supabase/               migraciones, semilla y verificación de base de datos
tests/                  pruebas
docs/                   arquitectura, dependencias, pendientes
```

## Qué funciona, qué es demo y qué falta

| | |
|---|---|
| ✅ Funciona y está probado | Sitio en celular y escritorio, cotizador con IVA, cobertura de 52 comunas, 24 h de anticipación, horario 08–17, vigencia 15 días, rechazo de campos manipulados, límite de solicitudes, enlaces de WhatsApp |
| ✅ Precios reales | Bidón 20 L $2.650 + IVA, bidón 10 L $1.900 + IVA |
| ⚠️ Datos de demostración | Precios de dispensadores, días de reparto (lunes a viernes) |
| ⚠️ Sin validar en tu entorno | Migraciones de base de datos (probadas solo en Postgres local) |
| ❌ No operativo | Asistente con IA, portal de clientes, facturación electrónica, guardado de cotizaciones con folio, PDF y correo |
