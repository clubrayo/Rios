-- =====================================================================
-- 6. Vendedores, atribución de pedidos y comisiones (Etapa 5)
--    y calendario de lunes a viernes en la planificación.
--    Se incluye desde verificacion.sql (misma sesión y funciones auxiliares).
-- =====================================================================
reset role;
select set_config('request.jwt.claim.sub', '', false);
-- Cuentas: dos vendedores confirmados, una cuenta sin confirmar y un usuario cualquiera.
insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000b1', 'Vendedor.Uno@demo.cl', now()),
  ('00000000-0000-0000-0000-0000000000b2', 'vendedor.dos@demo.cl', now()),
  ('00000000-0000-0000-0000-0000000000b3', 'sin.confirmar@demo.cl', null),
  ('00000000-0000-0000-0000-0000000000b9', 'intruso.ventas@demo.cl', now());

create or replace function pg_temp.pedido_v(clave text, telefono text, extra jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object(
    'idempotencyKey', clave, 'solicitanteNombre', 'Cliente de Vendedor', 'solicitanteTelefono', telefono,
    'mismoReceptor', true, 'direccion', 'Calle Comercial 100', 'comuna', 'Maipú', 'medioPago', 'efectivo',
    'fechaEntrega', primera_fecha_entrega(), 'lineas', '[{"productoId":"bid-20","cantidad":4}]'::jsonb) || extra;
$$;

-- ---------- 6.1 Habilitación de cuentas ----------
select pg_temp.esperar((select tasa = 0.20 and base = 'neto_total' and base_confirmada from configuracion_comisiones),
  'comisión inicial: 20 % sobre el total sin IVA (decisión documentada)');
select pg_temp.esperar((habilitar_vendedor('vendedor.uno@demo.cl', 'Vendedor Uno') ->> 'vinculado')::boolean,
  'el administrador de la base habilita un vendedor por correo y vincula su cuenta existente (sin importar mayúsculas)');
select pg_temp.esperar((habilitar_vendedor('vendedor.uno@demo.cl', 'Vendedor Uno') ->> 'vinculado')::boolean
  and (select count(*) from vendedores where correo = 'vendedor.uno@demo.cl') = 1,
  'repetir la habilitación no duplica la ficha ni la cuenta');
select pg_temp.esperar(not (habilitar_vendedor('sin.confirmar@demo.cl', 'Sin Confirmar') ->> 'vinculado')::boolean
  and (select user_id is null from vendedores where correo = 'sin.confirmar@demo.cl'),
  'una cuenta que no confirmó su correo no se vincula');
select pg_temp.esperar((habilitar_vendedor('vendedor.dos@demo.cl', 'Vendedor Dos') ->> 'vinculado')::boolean, 'habilitación y vinculación del segundo vendedor');
select pg_temp.esperar(not (habilitar_vendedor('futuro@demo.cl', 'Vendedor Futuro') ->> 'vinculado')::boolean,
  'un correo sin cuenta queda pendiente (no se crean cuentas ni contraseñas)');
insert into auth.users (id, email, email_confirmed_at) values ('00000000-0000-0000-0000-0000000000b4', 'futuro@demo.cl', now());
select id as vfuturo from vendedores where correo = 'futuro@demo.cl' \gset
set role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000000b4');
select pg_temp.esperar(not es_vendedor(), 'registrarse con el correo de un vendedor pendiente NO otorga el rol');
select pg_temp.falla(format($$select vincular_vendedor('%s')$$, :'vfuturo'), 'una cuenta no puede vincularse a sí misma como vendedor');
select pg_temp.como('00000000-0000-0000-0000-0000000000aa'); -- propietario
select pg_temp.esperar((vincular_vendedor(:'vfuturo') ->> 'vinculado')::boolean, 'el propietario vincula la cuenta cuando ya existe');
select cambiar_estado_vendedor(:'vfuturo', false);
select pg_temp.como('00000000-0000-0000-0000-0000000000b9');
select pg_temp.falla($$select habilitar_vendedor('intruso.ventas@demo.cl', 'Intruso')$$, 'un usuario cualquiera no puede habilitarse como vendedor');
select pg_temp.falla($$select configurar_comisiones(0.5, 'total', true, 'x')$$, 'un usuario cualquiera no puede cambiar la comisión');
select pg_temp.esperar(not es_vendedor() and (select count(*) from vendedores) = 0 and (select count(*) from comisiones) = 0,
  'un usuario sin rol no es vendedor ni ve vendedores o comisiones');
select pg_temp.falla($$select crear_pedido_vendedor('{}'::jsonb)$$, 'un usuario sin rol no puede ingresar pedidos como vendedor');
reset role;
set role anon;
select set_config('request.jwt.claim.sub', '', false);
select pg_temp.falla($$select habilitar_vendedor('x@demo.cl', 'X')$$, 'un visitante no puede habilitar vendedores');
select pg_temp.falla($$select crear_pedido_vendedor('{}'::jsonb)$$, 'un visitante no puede usar la creación de pedidos de vendedor');
select pg_temp.esperar((select count(*) from comisiones) = 0 and (select count(*) from vendedores) = 0, 'un visitante no ve vendedores ni comisiones');
reset role;
select id as v1 from vendedores where correo = 'vendedor.uno@demo.cl' \gset
select id as v2 from vendedores where correo = 'vendedor.dos@demo.cl' \gset

-- ---------- 6.2 Atribución desde la sesión ----------
set role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000000b1');
select pg_temp.esperar(es_vendedor() and mi_vendedor() = :'v1', 'el vendedor 1 tiene el rol leído de la base');
select crear_pedido_vendedor(pg_temp.pedido_v('40000000-0000-0000-0000-000000000001', '+56 9 4000 0001',
  jsonb_build_object('vendedorId', :'v2', 'vendedor_id', :'v2', 'origen', 'web'))) as rv1 \gset
select pg_temp.esperar((:'rv1'::jsonb ->> 'total')::int = 10000 and length(:'rv1'::jsonb ->> 'token') = 48,
  'el vendedor ingresa un pedido con las mismas validaciones y totales del formulario');
select pg_temp.esperar((select vendedor_id = :'v1' and origen = 'vendedor' and creado_por = '00000000-0000-0000-0000-0000000000b1'
  and estado = 'SOLICITADO' and confirmacion = 'pendiente' from pedidos_domicilio where numero = :'rv1'::jsonb ->> 'numero'),
  'el pedido se atribuye al vendedor de la sesión aunque el cuerpo indique otro vendedor, y entra al flujo normal (pendiente de confirmación)');
select pg_temp.esperar((crear_pedido_vendedor(pg_temp.pedido_v('40000000-0000-0000-0000-000000000001', '+56 9 4000 0001')) ->> 'repetido')::boolean,
  'reenviar el mismo pedido no lo duplica');
select pg_temp.esperar(not es_dia_operativo(primera_fecha_entrega() + ((6 - extract(isodow from primera_fecha_entrega())::int + 7) % 7)),
  'la validación del servidor rechaza el próximo sábado');
select pg_temp.falla(format($$select crear_pedido_vendedor(pg_temp.pedido_v('40000000-0000-0000-0000-000000000009', '+56 9 4000 0009', '{"fechaEntrega":"%s"}'))$$,
  primera_fecha_entrega() + ((6 - extract(isodow from primera_fecha_entrega())::int + 7) % 7)),
  'un vendedor no puede agendar un sábado (misma validación que el formulario público)');
select crear_pedido_vendedor(pg_temp.pedido_v('40000000-0000-0000-0000-000000000002', '+56 9 4000 0002',
  '{"lineas":[{"productoId":"bid-20","cantidad":6,"envasesEntregados":4}],"medioPago":"transferencia"}')) as rv1b \gset
select pg_temp.como('00000000-0000-0000-0000-0000000000b2');
select crear_pedido_vendedor(pg_temp.pedido_v('40000000-0000-0000-0000-000000000003', '+56 9 4000 0003')) as rv2 \gset
select pg_temp.falla($$select crear_pedido_vendedor(pg_temp.pedido_v('40000000-0000-0000-0000-000000000001', '+56 9 4000 0001'))$$,
  'un vendedor no puede reutilizar el envío de otro vendedor para ver o tomar su pedido');
-- Por el formulario público, el mismo vendedor no genera comisión.
select crear_pedido_domicilio(pg_temp.pedido_v('40000000-0000-0000-0000-000000000004', '+56 9 4000 0004')) as rweb \gset
reset role;
set role anon;
select set_config('request.jwt.claim.sub', '', false);
select crear_pedido_domicilio(pg_temp.pedido_v('40000000-0000-0000-0000-000000000005', '+56 9 4000 0005')) as ranon \gset
reset role;
select id as pv1 from pedidos_domicilio where numero = :'rv1'::jsonb ->> 'numero' \gset
select id as pv1b from pedidos_domicilio where numero = :'rv1b'::jsonb ->> 'numero' \gset
select id as pv2 from pedidos_domicilio where numero = :'rv2'::jsonb ->> 'numero' \gset
select pg_temp.esperar((select origen = 'web' and vendedor_id is null from pedidos_domicilio where numero = :'rweb'::jsonb ->> 'numero')
  and (select origen = 'web' and vendedor_id is null from pedidos_domicilio where numero = :'ranon'::jsonb ->> 'numero')
  and not exists (select 1 from comisiones c join pedidos_domicilio p on p.id = c.pedido_id where p.vendedor_id is null),
  'pedidos web (aunque los envíe un vendedor por el formulario público) no generan comisión');
select pg_temp.esperar((select count(*) from comisiones) = 3 and (select count(*) from pedidos_domicilio where vendedor_id is not null) = 3,
  'una comisión por cada pedido de vendedor (3), ninguna para los demás');
select pg_temp.esperar((select tasa = 0.20 and base_tipo = 'neto_total' and base_monto = 8403 and monto = 1681 and estado = 'estimada'
  from comisiones where pedido_id = :'pv1'),
  'comisión estimada: 20 % de $8.403 (total $10.000 sin IVA) = $1.681, con tasa y base guardadas');
select pg_temp.esperar((select base_monto = 16975 and monto = 3395 from comisiones where pedido_id = :'pv1b'),
  'la base incluye productos, envases y despacho antes de IVA: $20.200 con IVA → $16.975 → comisión $3.395');
select pg_temp.falla(format($$update pedidos_domicilio set vendedor_id = '%s' where id = '%s'$$, :'v2', :'pv1'),
  'ni un administrador de la base puede cambiar la atribución de un pedido');
select pg_temp.falla(format($$update comisiones set monto = 1 where pedido_id = '%s'$$, :'pv1'), 'el cálculo guardado de una comisión no se puede modificar');
select pg_temp.falla(format($$insert into comisiones (pedido_id, vendedor_id, tasa, base_tipo, base_monto, monto, pedido_creado_en) values ('%s', '%s', 0.2, 'neto_total', 1, 0, now())$$, :'pv1', :'v1'),
  'no puede haber dos comisiones para el mismo pedido');

-- ---------- 6.3 Aislamiento entre vendedores (RLS) ----------
set role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000000b1');
select pg_temp.esperar((select count(*) from pedidos_domicilio) = 2 and (select bool_and(vendedor_id = :'v1') from pedidos_domicilio),
  'el vendedor 1 solo ve sus 2 pedidos (no los del vendedor 2 ni los web)');
select pg_temp.esperar((select count(*) from pedidos_domicilio where id = :'pv2') = 0
  and (select count(*) from lineas_pedido_domicilio where pedido_id = :'pv2') = 0
  and (select count(*) from comisiones where vendedor_id = :'v2') = 0
  and (select count(*) from movimientos_comision m join comisiones c on c.id = m.comision_id where c.pedido_id = :'pv2') = 0,
  'consultando directo a la base, el vendedor 1 no lee el pedido, las líneas ni las comisiones del vendedor 2');
select pg_temp.esperar((select count(*) from comisiones) = 2 and (select count(*) from lineas_pedido_domicilio) = 2
  and (select count(*) from vendedores) = 1 and (select count(*) from eventos_pedido) = 0 and (select count(*) from rutas) = 0,
  'el vendedor ve solo sus comisiones, sus líneas y su propia ficha; no ve historial interno ni rutas');
update pedidos_domicilio set vendedor_id = :'v2', estado = 'ENTREGADO' where id = :'pv1';
update comisiones set estado = 'ganada', ganada_en = now() where pedido_id = :'pv1';
select pg_temp.falla($$insert into comisiones (pedido_id, vendedor_id, tasa, base_tipo, base_monto, monto, pedido_creado_en)
  select id, vendedor_id, 1, 'total', total, total, now() from pedidos_domicilio limit 1$$, 'un vendedor no puede insertar comisiones');
select pg_temp.falla(format($$select confirmar_pedido_telefono('%s', 'confirmo')$$, :'pv1'), 'un vendedor no puede confirmar pedidos');
select pg_temp.falla(format($$select anular_pedido('%s', 'no quiero')$$, :'pv2'), 'un vendedor no puede anular pedidos');
select pg_temp.esperar((select count(*) from pedidos_fecha_no_operativa()) = 0, 'un vendedor no ve la revisión de fechas no operativas');
select pg_temp.como('00000000-0000-0000-0000-0000000000b2');
select pg_temp.esperar((select count(*) from pedidos_domicilio) = 1 and (select count(*) from comisiones) = 1, 'el vendedor 2 solo ve su pedido y su comisión');
reset role;
select pg_temp.esperar((select vendedor_id = :'v1' and estado = 'SOLICITADO' from pedidos_domicilio where id = :'pv1')
  and (select estado = 'estimada' from comisiones where pedido_id = :'pv1'),
  'las escrituras directas del vendedor no tuvieron efecto (sin políticas de escritura)');
set role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000000aa');
select pg_temp.esperar((select count(*) from comisiones) = 3 and (select count(distinct vendedor_id) from comisiones) = 2
  and (select count(*) from pedidos_domicilio where vendedor_id is not null) = 3 and (select count(*) from vendedores) = 4,
  'Mauricio ve los pedidos y comisiones de ambos vendedores');
select pg_temp.esperar((select count(*) from comisiones where vendedor_id = :'v2') = 1, 'Mauricio puede filtrar por vendedor');

-- ---------- 6.4 Ciclo de la comisión: reprogramación, entrega, pago, reversa, anulación ----------
select confirmar_pedido_telefono(:'pv1', 'Confirmado con el cliente');
select reprogramar_pedido(:'pv1', siguiente_dia_operativo(primera_fecha_entrega()), 'El cliente pidió otro día');
select pg_temp.esperar((select vendedor_id = :'v1' from pedidos_domicilio where id = :'pv1')
  and (select count(*) from comisiones where pedido_id = :'pv1') = 1
  and (select estado = 'estimada' from comisiones where pedido_id = :'pv1')
  and (select count(*) from movimientos_comision m join comisiones c on c.id = m.comision_id where c.pedido_id = :'pv1') = 1,
  'confirmar y reprogramar conservan la atribución sin generar otra comisión');
reset role;
update pedidos_domicilio set estado = 'ENTREGADO', entregado_en = now(), recibido_por = 'Cliente' where id = :'pv1';
select pg_temp.esperar((select estado from comisiones where pedido_id = :'pv1') = 'estimada', 'entregado pero sin pagar: la comisión sigue estimada');
set role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000000aa');
select registrar_pago(:'pv1', 5000, 'efectivo', 'Abono');
select pg_temp.esperar((select estado from comisiones where pedido_id = :'pv1') = 'estimada', 'pago parcial: la comisión sigue estimada');
select registrar_pago(:'pv1', 5000, 'efectivo', 'Saldo');
select pg_temp.esperar((select estado = 'ganada' and ganada_en is not null from comisiones where pedido_id = :'pv1'),
  'entregado y pagado en su totalidad: la comisión pasa a ganada con su fecha de reconocimiento');
select registrar_pago(:'pv1', 100, 'efectivo', 'Pago repetido por error');
select pg_temp.esperar((select count(*) from movimientos_comision m join comisiones c on c.id = m.comision_id
  where c.pedido_id = :'pv1' and m.tipo = 'ganada') = 1, 'un pago repetido no duplica la comisión ganada');
reset role;
-- Corrección de la entrega (como revertir_cierre): reversa registrada.
update pedidos_domicilio set estado = 'SOLICITADO', entregado_en = null, recibido_por = null where id = :'pv1';
select pg_temp.esperar((select estado = 'estimada' and ganada_en is null from comisiones where pedido_id = :'pv1')
  and exists (select 1 from movimientos_comision m join comisiones c on c.id = m.comision_id
              where c.pedido_id = :'pv1' and m.tipo = 'reversa' and m.efecto_ganada = -1681),
  'si se corrige la entrega, la comisión vuelve a estimada y la reversa (-$1.681) queda registrada');
update pedidos_domicilio set estado = 'ENTREGADO', entregado_en = now(), recibido_por = 'Cliente' where id = :'pv1';
update pedidos_domicilio set estado = 'ENTREGADO' where id = :'pv1';
select pg_temp.esperar((select sum(m.efecto_ganada) from movimientos_comision m join comisiones c on c.id = m.comision_id where c.pedido_id = :'pv1') = 1681
  and (select count(*) from movimientos_comision m join comisiones c on c.id = m.comision_id where c.pedido_id = :'pv1') = 4,
  'al volver a entregarse se gana de nuevo: el historial suma $1.681 netos (estimada, ganada, reversa, ganada) y repetir no agrega movimientos');
set role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000000aa');
select anular_pedido(:'pv2', 'El cliente desistió');
select pg_temp.falla(format($$select anular_pedido('%s', 'otra vez')$$, :'pv2'), 'anular dos veces se rechaza');
select pg_temp.esperar((select estado = 'anulada' and anulada_en is not null from comisiones where pedido_id = :'pv2')
  and (select count(*) from movimientos_comision m join comisiones c on c.id = m.comision_id where c.pedido_id = :'pv2' and m.tipo = 'anulada') = 1
  and (select coalesce(sum(m.efecto_ganada), 0) from movimientos_comision m join comisiones c on c.id = m.comision_id where c.pedido_id = :'pv2') = 0,
  'un pedido anulado no suma comisión ganada y la anulación se registra una sola vez');
reset role;
-- Anular un pedido cuya comisión ya estaba ganada: reversa + anulación.
update pedidos_domicilio set estado = 'ENTREGADO', entregado_en = now(), recibido_por = 'X', monto_pagado = total, pago_estado = 'pagado' where id = :'pv1b';
update pedidos_domicilio set estado = 'ANULADO', anulado_en = now(), motivo_anulacion = 'Devolución completa' where id = :'pv1b';
select pg_temp.esperar((select estado from comisiones where pedido_id = :'pv1b') = 'anulada'
  and (select string_agg(m.tipo, ',' order by m.id) from movimientos_comision m join comisiones c on c.id = m.comision_id where c.pedido_id = :'pv1b') = 'estimada,ganada,reversa,anulada'
  and (select sum(m.efecto_ganada) from movimientos_comision m join comisiones c on c.id = m.comision_id where c.pedido_id = :'pv1b') = 0,
  'anular un pedido con comisión ganada registra la reversa y deja la ganada en $0');
select pg_temp.falla($$update movimientos_comision set efecto_ganada = 0$$, 'el historial de comisiones no se puede modificar');
select pg_temp.falla($$delete from movimientos_comision where true$$, 'el historial de comisiones no se puede borrar');
select pg_temp.falla(format($$delete from comisiones where pedido_id = '%s'$$, :'pv2'), 'una comisión no se puede borrar');

-- ---------- 6.5 Cambio de tasa: solo pedidos nuevos ----------
set role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000000aa');
select configurar_comisiones(0.10, 'neto_total', true, 'Prueba');
select pg_temp.como('00000000-0000-0000-0000-0000000000b1');
select pg_temp.esperar((select tasa from configuracion_comisiones) = 0.10, 'el vendedor puede ver la tasa vigente');
select crear_pedido_vendedor(pg_temp.pedido_v('40000000-0000-0000-0000-000000000006', '+56 9 4000 0006')) as rv1c \gset
select pg_temp.esperar((select monto from comisiones c join pedidos_domicilio p on p.id = c.pedido_id where p.numero = :'rv1c'::jsonb ->> 'numero') = 840
  and (select monto from comisiones where pedido_id = :'pv1') = 1681,
  'una nueva tasa aplica solo a pedidos nuevos; los anteriores conservan la suya');
select pg_temp.como('00000000-0000-0000-0000-0000000000aa');
select configurar_comisiones(0.20, 'neto_total', true, 'Decisión del 03-11-2026: 20 % sobre el total sin IVA.');
select cambiar_estado_vendedor(:'v2', false);
select pg_temp.como('00000000-0000-0000-0000-0000000000b2');
select pg_temp.esperar(not es_vendedor() and (select count(*) from pedidos_domicilio) = 0 and (select count(*) from comisiones) = 0,
  'un vendedor desactivado pierde el acceso; sus datos se conservan');
reset role;
select set_config('request.jwt.claim.sub', '', false);
select pg_temp.esperar((select count(*) from comisiones where vendedor_id = :'v2') = 1, 'las comisiones del vendedor desactivado se conservan');
select cambiar_estado_vendedor(:'v2', true);

-- ---------- 6.6 Calendario: planificación en días no operativos y revisión de fechas ----------
update configuracion set horario_reparto = '{"1":{"inicio":"08:30","fin":"17:30"},"2":{"inicio":"08:30","fin":"17:30"},"3":{"inicio":"08:30","fin":"17:30"},"4":{"inicio":"08:30","fin":"17:30"},"5":{"inicio":"08:30","fin":"17:30"}}';
-- Un pedido agendado un sábado antes del cambio de horario (no se modifica solo).
update pedidos_domicilio set estado = 'SOLICITADO', entregado_en = null, recibido_por = null, fecha_programada = '2027-01-09' where id = :'pv1';
set role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000000aa');
select pg_temp.esperar(exists (select 1 from pedidos_fecha_no_operativa() where id = :'pv1' and motivo = 'No hay atención ni reparto los sábados'),
  'Mauricio ve los pedidos con fecha no operativa y el motivo, sin que se cambie la fecha');
select planificar_reparto('2027-01-09') as plan_sab \gset
select planificar_reparto('2027-06-28') as plan_fer \gset
reset role;
select pg_temp.esperar((:'plan_sab'::jsonb ->> 'estado') = 'omitida' and (:'plan_sab'::jsonb ->> 'motivo') like '%sábados%'
  and (select count(*) from rutas where fecha = '2027-01-09') = 0
  and (select fecha_programada from pedidos_domicilio where id = :'pv1') = '2027-01-09'
  and exists (select 1 from ejecuciones_planificacion where fecha = '2027-01-09' and estado = 'omitida' and observaciones ->> 0 like 'Día no operativo%'),
  'planificar un sábado: registra el motivo y termina sin crear rutas ni asignar pedidos');
select pg_temp.esperar((:'plan_fer'::jsonb ->> 'estado') = 'omitida' and (:'plan_fer'::jsonb ->> 'motivo') like '%Feriado%'
  and (select count(*) from rutas where fecha = '2027-06-28') = 0,
  'planificar un lunes feriado: omitida con el motivo del feriado');
select pg_temp.esperar((ejecutar_planificacion_programada('secreto-de-pruebas-con-al-menos-32-caracteres', '2027-01-10') ->> 'estado') = 'omitida',
  'el proceso automático de las 00:30 también termina sin rutas en un día no operativo (domingo)');
-- NO_ENTREGADO un viernes antes de un lunes feriado: se reagenda al martes.
update pedidos_domicilio set fecha_programada = '2027-06-25', confirmacion = 'confirmado', metodo_confirmacion = 'telefono' where id = :'pv1';
set role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000000aa');
select crear_ruta('2027-06-25', 'cccc0000-0000-0000-0000-000000000001') as ruta_vie \gset
select agregar_a_ruta(:'pv1', :'ruta_vie');
select iniciar_ruta(:'ruta_vie');
select id as parada_vie from paradas where pedido_id = :'pv1' and estado = 'pendiente' \gset
select cerrar_parada(:'parada_vie', 'NO_ENTREGADO', null, 'No había nadie', null, null, null, gen_random_uuid()) as cierre_vie \gset
reset role;
select pg_temp.esperar((:'cierre_vie'::jsonb ->> 'nuevaFecha') = '2027-06-29' and (select fecha_programada from pedidos_domicilio where id = :'pv1') = '2027-06-29'
  and (select vendedor_id = :'v1' from pedidos_domicilio where id = :'pv1') and (select count(*) from comisiones where pedido_id = :'pv1') = 1,
  'una entrega fallida el viernes 25-06-2027 se reagenda al martes 29 (lunes feriado), sin tocar la atribución ni la comisión');
update pedidos_domicilio set fecha_programada = '2027-06-29' where id = :'pv1';
