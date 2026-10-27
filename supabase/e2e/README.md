# Prueba de punta a punta con una pila Supabase local

Verifica la aplicación compilada contra los mismos servidores que usa Supabase:
Postgres + **Supabase Auth (GoTrue)** + **PostgREST**, con una pasarela que expone `/auth/v1` y `/rest/v1`.

Comprueba, como visitante, cliente registrado, intruso y propietario, el acceso por URL directa,
por las API de la app y directamente contra la base (PostgREST), además del flujo completo de
cotización: borrador, cálculo, vista previa, emisión, PDF, copia inmutable, envío, revisión e historial.

## Requisitos (Linux o WSL)

- PostgreSQL 15 o superior (`initdb`, `pg_ctl`, `psql`) y `pdftotext` (poppler-utils).
- Binarios oficiales en una carpeta `BIN`:
  - `postgrest` — https://github.com/PostgREST/postgrest/releases (v12.2.3, `linux-static-x64`)
  - `auth` y su carpeta `migrations/` — https://github.com/supabase/auth/releases (v2.170.0, `x86`)

## Uso

```bash
npm run build
BIN=/ruta/a/binarios npm run e2e
```

La prueba usa una cuenta de propietario ficticia (`propietario.prueba@example.com`) y borra todo al terminar.

## Etapa 4

`ejecutar.sh` también corre `pedidos.mjs` (85 verificaciones): landing y pedido sin cuenta, reenvío sin duplicar,
campo trampa, seguimiento con token, comprobante (firma de archivo, queda en revisión), aislamiento del visitante,
proceso programado protegido y 4 ejecuciones simultáneas sin duplicados, confirmación telefónica, flota y
vinculación de repartidores, pedido confirmado después de planificar, portal del repartidor (solo sus rutas, sin
cierres antes de iniciar, reintento sin duplicar, sin doble ENTREGADO, NO_ENTREGADO al siguiente día operativo),
manifiesto PDF, corrección auditada y anulación. La app se inicia con `MODO_DATOS=supabase` y un
`PROCESO_PLANIFICACION_SECRETO` de prueba.
