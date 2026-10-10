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
