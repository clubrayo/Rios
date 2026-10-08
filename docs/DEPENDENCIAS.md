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

## Aviso sobre npm 10 al agregar paquetes

npm 10.9.x tiene un error interno (`Cannot read properties of null (reading 'edgesOut')`) al **resolver desde cero** las dependencias de Vitest 4. Por eso el lockfile se generó con npm 11.21.

- `npm ci` funciona con npm 10 porque usa el lockfile tal como está. Verificado.
- Para agregar o actualizar paquetes (`npm install <paquete>`), usa npm 11: `npx npm@11 install <paquete>`, o actualiza npm globalmente con `npm i -g npm@11`.

## Plataformas

El lockfile incluye los binarios nativos de Windows x64 (`@next/swc-win32-x64-msvc`, `@rolldown/binding-win32-x64-msvc`, `lightningcss-win32-x64-msvc`, `@img/sharp-win32-x64`), además de los de Linux y macOS.

## Sin cambios

Motor de cotizaciones (`src/lib/pricing`), utilidades (`src/lib/chile`), pruebas y migraciones SQL: idénticos a la Etapa 1.
