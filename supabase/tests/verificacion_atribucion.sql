-- =====================================================================
-- 9. Etapa 5.3: pedidos ingresados por el propietario con atribución de venta,
--    y DELETE con WHERE en funciones vigentes.
--    Se incluye desde verificacion.sql después de verificacion_ventas.sql
--    (usa sus vendedores :v1 y :v2, la cuenta sin confirmar y pg_temp.pedido_v).
-- =====================================================================
\set ON_ERROR_STOP on
reset role;
select set_config('request.jwt.claim.sub', '', false);

-- ---------- 9.0 DELETE con WHERE ----------
select pg_temp.esperar(not exists (
    select 1 from pg_proc where pronamespace = 'public'::regnamespace and prosrc ~* 'delete\s+from\s+[a-z_.]+\s*;'),
  'ninguna función vigente tiene un DELETE sin WHERE');
select pg_temp.esperar((select prosrc ~ 'delete from _pend where true;' from pg_proc where proname = '_ordenar_aproximado')
  and (select prosrc ~ 'delete from _rutas where true;' from pg_proc where proname = '_planificar_reparto'),
  'el orden aproximado y la planificación vacían sus tablas temporales con WHERE explícito');

select id as vsc from vendedores where correo = 'sin.confirmar@demo.cl' \gset
select id as vfut from vendedores where correo = 'futuro@demo.cl' \gset
select (select count(*) from comisiones) as com_antes \gset

-- ---------- 9.1 Venta propia de Mauricio ----------
set role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000000aa');
select crear_pedido_propietario(pg_temp.pedido_v('53000000-0000-0000-0000-000000000001', '+56 9 5300 0001')) as rp1 \gset
reset role;
select id as pp1 from pedidos_domicilio where numero = :'rp1'::jsonb ->> 'numero' \gset
select pg_temp.esperar((select origen = 'propietario' and vendedor_id is null and ingresado_por = 'propietario'
    and creado_por = '00000000-0000-0000-0000-0000000000aa' and estado = 'SOLICITADO' and confirmacion = 'pendiente' and total = 10000
    from pedidos_domicilio where id = :'pp1'),
  'venta propia: queda atribuida a Mauricio, ingresada por Mauricio y entra al flujo normal');
select pg_temp.esperar((select count(*) from comisiones where pedido_id = :'pp1') = 0, 'una venta propia no genera comisión');
select pg_temp.esperar((select actor = '00000000-0000-0000-0000-0000000000aa' and actor_tipo = 'propietario'
    and detalle ->> 'origen' = 'propietario' and detalle ->> 'ingresadoPor' = 'propietario' and not detalle ? 'atribuidoA'
    from eventos_pedido where pedido_id = :'pp1' and tipo = 'creado'),
  'el historial registra que lo ingresó Mauricio como venta propia');

-- ---------- 9.2 Venta atribuida a un vendedor ----------
set role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000000aa');
select crear_pedido_propietario(pg_temp.pedido_v('53000000-0000-0000-0000-000000000002', '+56 9 5300 0002',
  jsonb_build_object('vendedorId', :'v2', 'origen', 'web')), :'v1') as rp2 \gset
reset role;
select id as pp2 from pedidos_domicilio where numero = :'rp2'::jsonb ->> 'numero' \gset
select pg_temp.esperar((select origen = 'vendedor' and vendedor_id = :'v1' and ingresado_por = 'propietario'
    and creado_por = '00000000-0000-0000-0000-0000000000aa' from pedidos_domicilio where id = :'pp2'),
  'venta atribuida: el vendedor elegido por Mauricio (no el que diga el cuerpo), ingresada por Mauricio');
select pg_temp.esperar((select vendedor_id = :'v1' and tasa = 0.20 and base_tipo = 'neto_total' and base_monto = 8403 and monto = 1681 and estado = 'estimada'
    from comisiones where pedido_id = :'pp2'),
  'genera la comisión estimada con la tasa y la base vigentes (20 % de $8.403 = $1.681)');
select pg_temp.esperar((select count(*) = 1 and bool_and(motivo = 'Venta atribuida al vendedor por el propietario' and detalle ->> 'ingresadoPor' = 'propietario')
    from movimientos_comision m join comisiones c on c.id = m.comision_id where c.pedido_id = :'pp2'),
  'el movimiento de comisión indica que la venta la atribuyó el propietario');
select pg_temp.esperar((select actor = '00000000-0000-0000-0000-0000000000aa' and actor_tipo = 'propietario'
    and detalle ->> 'origen' = 'vendedor' and detalle ->> 'ingresadoPor' = 'propietario' and detalle ->> 'atribuidoA' = 'Vendedor Uno'
    from eventos_pedido where pedido_id = :'pp2' and tipo = 'creado'),
  'el historial registra por separado quién ingresó (Mauricio) y a quién se atribuye (vendedor)');

-- Reenvío del mismo pedido: no duplica pedido ni comisión, ni permite cambiar la atribución.
set role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000000aa');
select pg_temp.esperar((crear_pedido_propietario(pg_temp.pedido_v('53000000-0000-0000-0000-000000000002', '+56 9 5300 0002'), :'v1') ->> 'repetido')::boolean,
  'reenviar el mismo pedido atribuido no lo duplica');
select pg_temp.falla(format($$select crear_pedido_propietario(pg_temp.pedido_v('53000000-0000-0000-0000-000000000002', '+56 9 5300 0002'), '%s')$$, :'v2'),
  'reenviar la misma clave con otro vendedor se rechaza (no reatribuye)');
select pg_temp.falla($$select crear_pedido_propietario(pg_temp.pedido_v('53000000-0000-0000-0000-000000000002', '+56 9 5300 0002'))$$,
  'reenviar la misma clave como venta propia se rechaza');
reset role;
select pg_temp.esperar((select count(*) from pedidos_domicilio where idempotency_key = '53000000-0000-0000-0000-000000000002') = 1
  and (select count(*) from comisiones where pedido_id = :'pp2') = 1, 'sigue habiendo un pedido y una comisión');

-- ---------- 9.3 Vendedores no válidos ----------
set role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000000aa');
select pg_temp.falla(format($$select crear_pedido_propietario(pg_temp.pedido_v('53000000-0000-0000-0000-000000000003', '+56 9 5300 0003'), '%s')$$, :'vfut'),
  'no se puede atribuir a un vendedor desactivado');
select pg_temp.falla(format($$select crear_pedido_propietario(pg_temp.pedido_v('53000000-0000-0000-0000-000000000004', '+56 9 5300 0004'), '%s')$$, :'vsc'),
  'no se puede atribuir a un vendedor sin cuenta vinculada');
select pg_temp.falla($$select crear_pedido_propietario(pg_temp.pedido_v('53000000-0000-0000-0000-000000000005', '+56 9 5300 0005'), gen_random_uuid())$$,
  'no se puede atribuir a un identificador que no es vendedor');
reset role;
select pg_temp.esperar((select count(*) from pedidos_domicilio where idempotency_key in
    ('53000000-0000-0000-0000-000000000003', '53000000-0000-0000-0000-000000000004', '53000000-0000-0000-0000-000000000005')) = 0,
  'los intentos rechazados no crean pedidos');

-- Mismas reglas de fecha que el resto (no hay atajo para el propietario).
set role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000000aa');
select pg_temp.falla(format($$select crear_pedido_propietario(pg_temp.pedido_v('53000000-0000-0000-0000-000000000006', '+56 9 5300 0006', '{"fechaEntrega":"%s"}'), '%s')$$,
  primera_fecha_entrega() + ((6 - extract(isodow from primera_fecha_entrega())::int + 7) % 7), :'v1'),
  'un pedido del propietario tampoco se agenda en sábado');
select pg_temp.falla($$select crear_pedido_propietario(pg_temp.pedido_v('53000000-0000-0000-0000-000000000007', '+56 9 5300 0007', '{"comuna":"Comuna Inexistente"}'))$$,
  'un pedido del propietario respeta la cobertura');

-- ---------- 9.4 Permisos ----------
select pg_temp.como('00000000-0000-0000-0000-0000000000b1');
select pg_temp.falla(format($$select crear_pedido_propietario(pg_temp.pedido_v('53000000-0000-0000-0000-000000000008', '+56 9 5300 0008'), '%s')$$, :'v2'),
  'un vendedor no puede atribuir un pedido a otro vendedor');
select pg_temp.falla($$select crear_pedido_propietario(pg_temp.pedido_v('53000000-0000-0000-0000-000000000009', '+56 9 5300 0009'))$$,
  'un vendedor no puede ingresar ventas como propietario');
select pg_temp.falla(format($$select _crear_pedido_domicilio(pg_temp.pedido_v('53000000-0000-0000-0000-000000000010', '+56 9 5300 0010'), '%s', 'vendedor', 'propietario')$$, :'v2'),
  'nadie llama directamente a la creación interna');
select crear_pedido_vendedor(pg_temp.pedido_v('53000000-0000-0000-0000-000000000011', '+56 9 5300 0011', jsonb_build_object('vendedorId', :'v2'))) as rpv \gset
select pg_temp.esperar((select vendedor_id = :'v1' and ingresado_por = 'vendedor' and creado_por = '00000000-0000-0000-0000-0000000000b1'
    from pedidos_domicilio where numero = :'rpv'::jsonb ->> 'numero'),
  'el vendedor sigue ingresando pedidos solo a su nombre, con ingreso = vendedor');
-- Visibilidad: el vendedor 1 ve el pedido que Mauricio le atribuyó; no ve la venta propia de Mauricio.
select pg_temp.esperar((select count(*) from pedidos_domicilio where id = :'pp2') = 1
    and (select count(*) from comisiones where pedido_id = :'pp2') = 1
    and (select count(*) from pedidos_domicilio where id = :'pp1') = 0,
  'el vendedor ve en su tablero la venta que Mauricio le atribuyó, y no la venta propia de Mauricio');
select pg_temp.como('00000000-0000-0000-0000-0000000000b2');
select pg_temp.esperar((select count(*) from pedidos_domicilio where id in (:'pp1', :'pp2')) = 0
    and (select count(*) from comisiones where pedido_id = :'pp2') = 0,
  'el otro vendedor no ve el pedido ni la comisión atribuidos al vendedor 1');
select pg_temp.como('00000000-0000-0000-0000-0000000000b9');
select pg_temp.falla($$select crear_pedido_propietario(pg_temp.pedido_v('53000000-0000-0000-0000-000000000012', '+56 9 5300 0012'))$$,
  'un usuario cualquiera no puede usar el ingreso del propietario');
reset role;
set role anon;
select set_config('request.jwt.claim.sub', '', false);
select pg_temp.falla($$select crear_pedido_propietario(pg_temp.pedido_v('53000000-0000-0000-0000-000000000013', '+56 9 5300 0013'))$$,
  'un visitante no puede usar el ingreso del propietario');
reset role;
-- El formulario público sigue sin comisión y queda como ingreso de cliente.
select crear_pedido_domicilio(pg_temp.pedido_v('53000000-0000-0000-0000-000000000014', '+56 9 5300 0014')) as rweb \gset
select pg_temp.esperar((select origen = 'web' and vendedor_id is null and ingresado_por = 'cliente' from pedidos_domicilio where numero = :'rweb'::jsonb ->> 'numero'),
  'un pedido web queda como ingreso de cliente, sin vendedor');

-- ---------- 9.5 Inmutabilidad y flujo ----------
select pg_temp.falla(format($$update pedidos_domicilio set vendedor_id = '%s' where id = '%s'$$, :'v2', :'pp2'), 'la atribución no se cambia después de crear el pedido');
select pg_temp.falla(format($$update pedidos_domicilio set ingresado_por = 'vendedor' where id = '%s'$$, :'pp2'), 'quién ingresó el pedido no se cambia');
select pg_temp.falla(format($$update pedidos_domicilio set origen = 'propietario', vendedor_id = null where id = '%s'$$, :'pp2'), 'una venta atribuida no se convierte en venta propia');
set role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000000aa');
select confirmar_pedido_telefono(:'pp2', 'Confirmado con el cliente');
select reprogramar_pedido(:'pp2', siguiente_dia_operativo((select fecha_programada from pedidos_domicilio where id = :'pp2') + 1), 'Cliente pide otro día');
reset role;
select pg_temp.esperar((select confirmacion = 'confirmado' and vendedor_id = :'v1' and ingresado_por = 'propietario' from pedidos_domicilio where id = :'pp2')
    and (select count(*) from comisiones where pedido_id = :'pp2') = 1,
  'confirmar y reprogramar conserva la atribución sin una segunda comisión');
set role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000000aa');
select anular_pedido(:'pp2', 'El cliente desistió');
reset role;
select pg_temp.esperar((select estado = 'anulada' and monto = 1681 from comisiones where pedido_id = :'pp2')
    and (select count(*) from movimientos_comision m join comisiones c on c.id = m.comision_id where c.pedido_id = :'pp2' and m.tipo = 'anulada') = 1,
  'anular el pedido anula la comisión con las reglas vigentes');
select pg_temp.esperar((select count(*) from comisiones) = :com_antes + 2,
  'en total se crearon solo dos comisiones nuevas (la venta atribuida por Mauricio y la del vendedor)');

-- Pedidos anteriores a la migración: la columna nueva no tiene valor por defecto ni se rellena,
-- así que los pedidos existentes quedan sin cambios (ingresado_por null; se muestran según su origen).
select pg_temp.esperar((select is_nullable = 'YES' and column_default is null from information_schema.columns
    where table_name = 'pedidos_domicilio' and column_name = 'ingresado_por'),
  'la columna nueva no reescribe los pedidos existentes (sin valor por defecto)');
select set_config('request.jwt.claim.sub', '', false);
