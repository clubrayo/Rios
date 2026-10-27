# Auditoría de dependencias · 08-10-2026

## Resultado

| Verificación (instalación limpia) | Node 22.22.0 / npm 10.9.4 | Node 20.20.2 / npm 10.9.4 |
|---|---|---|
| `npm ci` | ✅ | ✅ |
| `npm test` | ✅ 34/34 | ✅ 34/34 |
| `npm run typecheck` | ✅ sin errores | ✅ sin errores |
| `npm audit` | ✅ **0 vulnerabilidades** | — |
| `npm run db:test` (migraciones) | ✅ 39 verificaciones | — |

Antes: 8 vulnerabilidades (4 moderadas, 2 altas, 2 críticas).

## Cambios

| Paquete | Antes | Ahora | Avisos corregidos |
|---|---|---|---|
| next | 15.5.27 | **16.4.0** | PostCSS 8.4.31 interno (alta): XSS por `</style>` y lectura de archivos `.map` vía `sourceMappingURL` (GHSA-qx2v-qp2m-jg93, GHSA-6g55-p6wh-862q, GHSA-fxqj-rqcc-2cmp, GHSA-r28c-9q8g-f849). Next 16.4.0 trae PostCSS 8.5.23. Ninguna versión 15.x lo corrige. |
| vitest | 2.1.9 | **4.1.11** | Tinypool (crítica, RCE por contaminación de prototipo: GHSA-5gmw-xhrv-c9v3, GHSA-85c8-ppgw-ccpr), @vitest/mocker (moderada, lectura arbitraria: GHSA-82fw-gwwq-j7x9). Vitest 4 ya no usa Tinypool. |
| vite | 5.4.21 (transitiva) | **8.3.3** (directa) | esbuild ≤ 0.24.2 (moderada, GHSA-67mh-4wv8-2f99). Vite 8 usa Rolldown y ya no instala esbuild. |
| react / react-dom | ^19.0.0 | ^19.2.0 | Alineado con Next 16. |

### Por qué Vitest 4.1.11 y no 5.0.3

`npm audit fix --force` proponía Vitest 5.0.3, que exige Node 22.12 o superior y dejaría fuera Node 20.
La versión 4.1.11 corrige las mismas vulnerabilidades y funciona con Node 20, 22 y 24. La configuración (`vitest.config.ts`) no necesitó cambios.

### Next 15 → 16

Es un cambio mayor, pero todavía no existe código de Next en el proyecto (las páginas llegan en la Etapa 2), así que no hubo nada que migrar. La Etapa 2 se escribirá directamente para Next 16.

## Requisitos de Node

`package.json` declara `"engines": { "node": ">=20.19.0 <21 || >=22.12.0" }`, que es el mínimo de Vite 8.
Recomendado: **Node 22 LTS o 24 LTS**.

## Actualización de seguridad (26-10-2026)

`npm audit` reportó avisos nuevos publicados después de la entrega del 21-10:

| Paquete | Antes | Ahora | Aviso | Cambio |
|---|---|---|---|---|
| `next` | 16.4.0 | **16.4.3** | Crítico: ejecución remota de código en la optimización de imágenes con SVG (GHSA-2464-fhr4-w9xw) y en funciones `use cache` (GHSA-673q-mjm6-r5xr); denegación de servicio con Server Actions (GHSA-p3m5-59mp-jv5r). Next 16.4.0 además detiene `next build` por esta razón | Versión de corrección, sin cambios de código |
| `zod` | 3.25.76 | **4.6.7** | Alto: consumo de memoria al validar colecciones grandes (GHSA-mrhx-c7xc-m3w5). No hay corrección para Zod 3 | Versión mayor, migrada a mano (no con `audit fix --force`) |

Cambios por Zod 4, revisados uno a uno:
- `required_error` / `errorMap` → `error` (formulario de pedidos).
- `z.record(valor)` → `z.record(clave, valor)` (eventos de cotización).
- Edición de contactos: en Zod 4 un valor por defecto dentro de un campo opcional sí se aplica, por lo que una edición parcial habría cambiado el tipo a “empresa”. El esquema de edición ahora se arma sin el default; una prueba lo verifica (solo cambia lo enviado).
- Los demás valores por defecto están en esquemas completos (borrador de cotización) y no cambian de comportamiento.

Resultado: `found 0 vulnerabilities`.

## Etapa 4 (21-10-2026)

- `vitest` 4.1.11 → **4.1.12** (versión de corrección). `npm audit` reportó dos avisos moderados nuevos en `@vitest/mocker` ≤ 4.1.11 (GHSA-qxg6-89mg-rqv8 y GHSA-xp26-3454-mjgp). Es una dependencia de desarrollo (no llega al sitio publicado). Se actualizó dentro de la misma versión mayor, sin `audit fix --force`. Resultado: `found 0 vulnerabilities`.
- No se agregaron dependencias de producción: mapas (OpenRouteService) se llama con `fetch`; el PDF del manifiesto usa `pdf-lib`.

## Aviso sobre npm 10 al agregar paquetes

npm 10.9.x tiene un error interno (`Cannot read properties of null (reading 'edgesOut')`) al **resolver desde cero** las dependencias de Vitest 4. Por eso el lockfile se generó con npm 11.21.

- `npm ci` funciona con npm 10 porque usa el lockfile tal como está. Verificado.
- Para agregar o actualizar paquetes (`npm install <paquete>`), usa npm 11: `npx npm@11 install <paquete>`, o actualiza npm globalmente con `npm i -g npm@11`.

## Plataformas

El lockfile incluye los binarios nativos de Windows x64 (`@next/swc-win32-x64-msvc`, `@rolldown/binding-win32-x64-msvc`, `lightningcss-win32-x64-msvc`, `@img/sharp-win32-x64`), además de los de Linux y macOS.

## Sin cambios

Motor de cotizaciones (`src/lib/pricing`) y las migraciones SQL de etapas anteriores: sin cambios. La Etapa 4 agrega una migración nueva.
