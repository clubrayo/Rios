# Portal privado y cotizaciones formales (Etapa 3)

## Qué hace

| Quién | Puede | No puede |
|---|---|---|
| **Visitante** | Ver el sitio y usar el cotizador referencial | Entrar a `/portal`, `/cuenta` ni a ninguna API privada |
| **Cliente registrado** | Crear cuenta, registrar su empresa, solicitar cotizaciones formales, ver sus solicitudes | Entrar al portal (responde 404), ver cotizaciones, PDF, clientes ni datos ajenos |
| **Mauricio (propietario)** | Buscar clientes y contactos, crearlos sin cuenta, generar, emitir, enviar y corregir cotizaciones en PDF, ver el historial | Borrar cotizaciones emitidas o su historial (quedan para siempre) |

## Habilitar la cuenta de Mauricio

El rol de propietario **no** se obtiene registrándose ni escribiendo un nombre: se asigna una sola vez, desde SQL, a una cuenta concreta.

**Necesito el correo con que Mauricio ingresará.** Entre los correos entregados está `mrios@riosdemanantiales.cl`, pero no supuse que sea el suyo: confírmalo antes del paso 3.

1. **Proyecto Supabase.** Crea el proyecto y aplica la base:
   ```bash
   supabase link --project-ref <ref>
   supabase db push              # aplica supabase/migrations/
   ```
   Luego ejecuta `supabase/seed.sql` en el editor SQL. (No apliques `supabase/tests/stub_supabase.sql`: es solo para pruebas locales.)
2. **Autenticación** (Authentication › URL Configuration): Site URL `https://riosdemanantiales.cl` y en Redirect URLs agrega `https://riosdemanantiales.cl/auth/confirmar` (y `http://localhost:3000/auth/confirmar` para pruebas). Deja activa la confirmación de correo.
3. **Crear la cuenta** en Authentication › Users › *Add user* › *Create new user*, con el correo de Mauricio y una contraseña segura, marcando *Auto Confirm User*.
4. **Asignar el rol** en el editor SQL:
   ```sql
   select asignar_propietario('CORREO_DE_MAURICIO', 'Mauricio Ríos');
   ```
   La función solo la puede ejecutar el administrador de la base; la API la rechaza para cualquier usuario.
5. **Variables** en `.env.local` (o en Vercel): `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`. Reinicia la app.
6. **Probar:** entra a `/ingresar` con esa cuenta; debe llevarte a `/portal`.

Para quitar el acceso: `select quitar_propietario('CORREO');`

## Cómo se protege

1. **Proxy de Next** (`src/proxy.ts`): renueva la sesión y redirige al ingreso a quien entra a `/portal` sin sesión.
2. **Cada página del portal** vuelve a verificar la sesión con el servidor de autenticación y el rol en la base. Si no es propietario, responde 404.
3. **Cada API del portal** (`conPropietario`) responde 401 sin sesión y 403 sin rol, antes de leer datos.
4. **RLS en la base**: directorio, cotizaciones, historial, solicitudes y datos bancarios solo son visibles para `es_propietario()`. Aunque alguien llamara a Supabase directamente con su sesión, no obtendría nada.
5. **La aplicación no usa la clave `service_role`.** Todo pasa con la sesión del usuario y RLS.
6. **Triggers**: una cotización emitida no se puede modificar ni borrar; el historial tampoco. El folio lo asigna la base.

Lo verifican `npm run db:test` (128 comprobaciones SQL) y `supabase/e2e` (106 comprobaciones de punta a punta con Supabase Auth y PostgREST reales).

## Clientes enrolados y contactos no enrolados

- **Contacto no enrolado**: Mauricio lo crea en *Clientes › Nuevo contacto* indicando el canal (WhatsApp, correo, teléfono). Basta un nombre o razón social; el RUT es opcional pero, si se informa, se valida. No se crea ninguna cuenta.
- **Cliente enrolado**: se registra en `/registro`, completa su empresa en `/cuenta` y puede pedir cotizaciones formales desde el cotizador.
- **Sin duplicados por RUT.** Si alguien se registra con el RUT de un contacto existente, no se crea otra empresa ni se le da acceso: queda una **solicitud de vínculo** que Mauricio aprueba en *Solicitudes*. Así nadie puede apropiarse del historial de otro declarando su RUT. Mauricio también puede vincular una cuenta a un contacto con su correo, desde la ficha del cliente.

## Cotizaciones

Estados: **borrador → emitida → enviada → aceptada / rechazada**, y **vencida** cuando pasa la vigencia. Al corregir una emitida se crea una **revisión** (mismo folio, `rev. 2`); al emitirla, la anterior queda **reemplazada** y se conserva.

- Los montos los calcula siempre el servidor con el motor de precios. El navegador no envía totales.
- Mauricio puede fijar precio unitario, descuento por línea (hasta 50 %), despacho, crédito a 30 días, vigencia, condición de pago y observaciones.
- No se puede emitir con precios de demostración: hay que indicar el precio acordado.
- Al emitir se guarda una **copia completa** (emisor, destinatario, líneas, precios, condiciones). El PDF de una cotización emitida se genera siempre desde esa copia.
- El PDF dice “COTIZACIÓN” y lleva en el pie: “Este documento es una cotización. No es una factura ni un documento tributario electrónico.”

### Entrega al destinatario

| Acción | ¿Cambia el estado? |
|---|---|
| Ver o descargar el PDF | No (queda en el historial) |
| Compartir PDF (celular) | No: abre el menú del teléfono; no confirma la recepción |
| Abrir chat de WhatsApp | No: solo abre el chat con un texto |
| “Ya la envié” + canal + confirmación | **Sí → Enviada** |
| Correo enviado y confirmado por el proveedor | **Sí → Enviada** |
| Correo que falla | No (queda “correo fallido” en el historial) |

**WhatsApp:** el enlace `wa.me` no puede adjuntar archivos. En el **celular**, “Compartir PDF” usa el menú de compartir del teléfono, donde se elige WhatsApp y el PDF va adjunto. En el **computador** el PDF se descarga para adjuntarlo a mano. Adjuntarlo automáticamente requeriría la **API de WhatsApp Business** (cuenta de Meta verificada, número dedicado, plantillas aprobadas y costo por conversación): no está implementado.

**Correo:** opcional. Se envía desde el servidor con Resend, adjuntando el PDF, y solo después de que Mauricio confirma. Para activarlo:
1. Crea una cuenta en resend.com y verifica el dominio `riosdemanantiales.cl` (registros DNS).
2. Define `CORREO_PROVEEDOR=resend`, `RESEND_API_KEY`, `CORREO_REMITENTE="Ríos de Manantiales <ventas1@riosdemanantiales.cl>"` y, si quieres, `CORREO_RESPONDER_A`.

Sin esto, el portal ofrece descargar el PDF y enviarlo desde el correo habitual.

### Documentos

Los PDF no se guardan en un almacenamiento público ni tienen enlaces permanentes: se generan en cada solicitud y solo para el propietario con sesión. El destinatario no necesita cuenta: recibe el archivo por WhatsApp o correo.

## Datos que faltan para el PDF

| Dato | Estado |
|---|---|
| Datos bancarios para transferencia | **Pendiente.** Se cargan en *Portal › Configuración*; si faltan, el PDF no los muestra |
| Condiciones generales | Opcional, en *Configuración* |
| Logo en alta resolución | Se usa el recibido (220 px en el PDF) |
| Dirección exacta (“Burras”) | Pendiente de confirmar; está en la tabla `configuracion` |

## Prueba de punta a punta (opcional, Linux o WSL)

Requiere PostgreSQL 15+ y los binarios oficiales de PostgREST (v12) y Supabase Auth (v2.170) en una carpeta:

```bash
npm run build
BIN=/ruta/a/binarios bash supabase/e2e/ejecutar.sh
```

Levanta Postgres + Supabase Auth + PostgREST + una pasarela que imita las rutas de Supabase, arranca la app compilada y ejecuta `supabase/e2e/permisos.mjs`.
