# Vendedores y comisiones (Etapa 5)

## Qué hace

- **Portal del vendedor** (`/ventas`): cada vendedor ingresa pedidos a domicilio (*Nuevo pedido*) con el mismo
  formulario, las mismas validaciones y el mismo cálculo que el pedido web. El pedido entra al flujo normal:
  pendiente de confirmación → confirmación telefónica de Mauricio → planificación de las 00:30 → reparto.
- **Atribución automática**: la base toma al vendedor desde la sesión (`crear_pedido_vendedor`). El vendedor no
  puede elegir a otro ni cambiar la atribución; cualquier campo de vendedor en la solicitud se descarta. Un trigger
  impide cambiar la atribución después de creado el pedido (ni siquiera desde el editor SQL).
- **Comisión** calculada en la base, guardada por pedido con su tasa, base y monto, y un historial inmutable.
- **Tablero individual** con pedidos cargados, comisión estimada y ganada, detalle por pedido y resúmenes diario,
  semanal (lunes a domingo), mensual y anual en pesos, con filtro por período (hora de Chile).
- **Vista de Mauricio** (`/portal/ventas`): ambos vendedores, filtro por vendedor, totales por vendedor,
  habilitación de cuentas y regla de comisión. El detalle de cada pedido muestra el vendedor y su comisión.

## Habilitar las cuentas de Cristian Lizama y Claudia Godoy

No se crean cuentas ni contraseñas desde el código. Cada persona crea su propia cuenta:

1. La persona entra a **`/registro`** con su correo y una contraseña propia, y **confirma el correo**:
   - Cristian Lizama — `clizamar11@gmail.com`
   - Claudia Godoy — `claudiaa.godooy.123@gmail.com`

   (Alternativa: Supabase › Authentication › Users › *Invite user*, para que reciba el enlace y defina su contraseña.)
2. Mauricio la habilita, de una de estas dos formas:
   - **Portal** › Ventas › *Vendedores* › nombre + correo › **Habilitar**. Si la cuenta ya existe y está confirmada,
     queda vinculada al instante; si aún no existe, la ficha queda *pendiente* y luego se pulsa **Vincular**.
   - **Editor SQL de Supabase** (como administrador):
     ```sql
     select habilitar_vendedor('clizamar11@gmail.com', 'Cristian Lizama');
     select habilitar_vendedor('claudiaa.godooy.123@gmail.com', 'Claudia Godoy');
     -- Revisar:
     select nombre, correo, activo, user_id is not null as vinculado from vendedores order by nombre;
     ```
3. Al ingresar en `/ingresar`, el vendedor llega a `/ventas`.

Reglas:
- Repetir la habilitación **no duplica** la ficha ni la cuenta (el correo es único; se reactiva si estaba desactivada).
- Registrarse con el correo de un vendedor, o declarar un nombre, **no** otorga el rol: solo Mauricio (o un
  administrador de la base) lo habilita, y solo se vincula una cuenta **con el correo confirmado**.
- La cuenta del propietario o de un repartidor no puede ser vendedor.
- *Desactivar* quita el acceso de inmediato y conserva pedidos y comisiones.

## Comisión: regla vigente

| | |
|---|---|
| Tasa | **20 %** por cada pedido ingresado por el vendedor |
| Base | **Total sin IVA**: todo lo que paga el cliente antes del IVA (recargas + envases nuevos + despacho). Decisión del 03-11-2026 |
| Ejemplo | 4 recargas de 20 L = $10.000 con IVA → $8.403 sin IVA → comisión **$1.681** |
| Ejemplo | 6 recargas + 2 envases nuevos = $20.200 → $16.975 sin IVA → comisión **$3.395** |
| Estimada | Al cargar el pedido |
| Ganada | Cuando el pedido está **ENTREGADO y pagado en su totalidad** (monto pagado ≥ total). Se registra la fecha |
| Anulada | Si el pedido se anula. No suma comisión ganada |
| Reprogramación | Conserva la atribución y la comisión (no se crea otra) |
| Reversa | Si se corrige una entrega o deja de cumplirse la condición, la comisión vuelve a estimada y la reversa queda registrada con su fecha |
| Pedidos web o de Mauricio | No generan comisión |

La tasa y la base se pueden cambiar en Portal › Ventas › *Regla de comisión* (o con
`select configurar_comisiones(0.20, 'neto_total', true, 'nota')`). El cambio aplica **solo a pedidos nuevos**:
cada comisión conserva la tasa y la base con que se calculó. Bases disponibles: `neto_total` (vigente),
`neto_productos` (solo recargas, sin envases ni despacho) y `total` (con IVA).

> Regla inicial **para revisar con Mauricio**: el momento en que la comisión se considera ganada (entregado + pagado
> completo) se puede ajustar sin perder historial.

### Sin duplicados

- Una comisión por pedido (índice único). Reenviar el mismo pedido devuelve el ya creado.
- El estado solo cambia cuando la condición cambia: repetir un pago, volver a planificar, reprogramar o intentar
  anular dos veces no agrega movimientos.
- El cálculo guardado (tasa, base, monto) y el historial no se pueden modificar ni borrar.

## Cómo se agrupan los totales

Zona horaria `America/Santiago`; semanas de lunes a domingo.

- **Pedidos cargados y comisión estimada**: por la **fecha de creación** del pedido (la estimada excluye anulados).
- **Comisión ganada**: por la **fecha en que se reconoce**. Una reversa resta en la fecha en que ocurre, así un
  período ya informado no cambia y la diferencia queda visible donde se produjo (*Ganada neta = ganada + reversas*).

Cada pedido muestra su fecha de carga y su fecha de reconocimiento para conciliar ambos totales.

## Seguridad

- Páginas `/ventas` y API `/api/ventas/*`: sesión + rol de vendedor leído de la base (sin rol → 404/403).
- Políticas RLS: el vendedor solo lee sus pedidos, líneas, comisiones, movimientos y su propia ficha; no tiene
  políticas de escritura (todo pasa por funciones). Mauricio lee todo.
- Probado también **consultando directo a Supabase** con la sesión del vendedor (PostgREST): no lee ni modifica
  datos del otro vendedor, no cambia la atribución, no marca comisiones como ganadas, no se crea comisiones.
- Nota: sobre sus propios pedidos, el vendedor puede leer todas las columnas del pedido (incluidas las notas
  internas). Si Mauricio prefiere ocultarlas, se puede pasar a una vista con columnas limitadas.

## Pedidos que ingresa Mauricio (Etapa 5.3)

*Portal › Pedidos › Nuevo pedido* usa el mismo formulario y las mismas validaciones que el pedido web y el del
vendedor (cobertura, mínimos, capacidad, horario, calendario y feriados), más el selector obligatorio
**Venta atribuida a**:

| Selección | Atribución (`origen`, `vendedor_id`) | Comisión | Tablero del vendedor |
|---|---|---|---|
| Mauricio Ríos — venta propia (predeterminada) | `propietario`, sin vendedor | No | No aparece |
| Un vendedor activo con cuenta vinculada | `vendedor`, ese vendedor | Sí, con la tasa, la base, el reconocimiento y las reversas vigentes (sin cambios) | Aparece, marcado "Ingresado por Mauricio" |

- La lista de vendedores se lee de la base en cada visita (hoy: Cristian Lizama y Claudia Godoy). Un vendedor
  desactivado o sin cuenta vinculada no aparece y la base lo rechaza aunque se envíe su id.
- **Quién ingresó** y **a quién se atribuye** se guardan por separado: `creado_por` (usuario) e `ingresado_por`
  (`cliente`, `vendedor` o `propietario`) frente a `origen` y `vendedor_id`. El historial del pedido
  ("Pedido recibido · ingresado por Mauricio · venta atribuida a …"), el movimiento de comisión
  ("Venta atribuida al vendedor por el propietario") y el detalle del pedido (*Ingresado por* / *Venta atribuida a*)
  muestran ambos.
- La atribución se fija al crear el pedido: no hay pantalla para cambiarla y la base rechaza cualquier cambio
  de `origen`, `vendedor_id`, `creado_por` o `ingresado_por`, también desde SQL.
- Solo el propietario puede elegir vendedor: lo verifica la ruta `/api/portal/pedidos` (sesión de propietario)
  y otra vez la base (`crear_pedido_propietario` exige `es_propietario()`). Los vendedores siguen usando
  `/api/ventas/pedidos` y `crear_pedido_vendedor`, que toma el vendedor de la sesión y descarta cualquier otro.
- Reenviar el mismo formulario (misma clave) devuelve el pedido ya creado; con otra atribución se rechaza. No se
  duplica el pedido ni la comisión.
- Los pedidos ya existentes no se modifican: `ingresado_por` queda vacío y se muestra según su origen.

## Migraciones

`supabase/migrations/20261103000001_vendedores_comisiones.sql` — incremental: los pedidos existentes quedan como
`origen = 'web'`, sin vendedor ni comisión. Aplicar después de las migraciones del 26-10-2026.

`supabase/migrations/20261214000001_atribucion_venta_propietario.sql` (Etapa 5.3) — columna `ingresado_por`,
`crear_pedido_propietario`, texto del movimiento de comisión y `DELETE … WHERE true` en `_ordenar_aproximado` y
`_planificar_reparto`. No cambia pedidos, cotizaciones ni comisiones existentes.

## Pruebas

- `npm run db:test` (sección 6): habilitación, atribución, aislamiento por RLS, ciclo completo de la comisión.
- `supabase/e2e/ventas.mjs` (dentro de `npm run e2e`): las mismas reglas por URL, API y PostgREST.
- `npm run db:test` (sección 9, `verificacion_atribucion.sql`): venta propia y atribuida, comisión, permisos,
  visibilidad, inmutabilidad, reenvíos sin duplicados y ausencia de `DELETE` sin `WHERE` en funciones vigentes.
- `tests/atribucion.test.ts`: selector obligatorio, campos de vendedor descartados, textos y resúmenes.

## Paso a producción (después de revisar)

Los cambios están listos para revisión; nada se aplicó en el proyecto Supabase de la empresa.

1. **Respaldo** de la base (Supabase › Database › Backups) antes de migrar.
2. `supabase db push` aplica solo las dos migraciones nuevas, en orden (las anteriores no se repiten):
   - `20261103000001_vendedores_comisiones.sql` — vendedores, atribución, comisiones y RLS.
   - `20261103000002_horario_lunes_viernes.sql` — horario L-V 08:30-17:30, planificación que omite días no
     operativos y revisión de pedidos con fecha no operativa.
   Ninguna borra datos ni cambia la fecha de pedidos existentes.
3. Publicar la nueva versión del sitio (Netlify). No hay variables de entorno nuevas.
4. **Revisar** *Portal › Pedidos › “Revisar: pedidos en días sin atención ni reparto”*: los pedidos agendados un
   sábado (por ejemplo, los de prueba del 7 de noviembre si se cargó `supabase/pruebas/pedidos_prueba.sql`)
   aparecen ahí; cambiarles la fecha o anularlos.
5. Habilitar a Cristian y Claudia (arriba) y pedirles que ingresen en `/ingresar`.
6. Confirmar con Mauricio la regla de “comisión ganada” y, si cambia, ajustarla antes de liquidar comisiones.
