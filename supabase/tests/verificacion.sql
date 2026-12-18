-- Verificación de seguridad e integridad del modelo de datos.
-- Se ejecuta con ON_ERROR_STOP: cualquier fallo detiene el script.
\set ON_ERROR_STOP on
set client_min_messages = warning;
\pset tuples_only on
\o /dev/null

-- ---------- Datos de prueba ----------
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'cliente-a@demo.cl'),
  ('00000000-0000-0000-0000-00000000000b', 'cliente-b@demo.cl'),
  ('00000000-0000-0000-0000-0000000000ad', 'admin@demo.cl'),
  ('00000000-0000-0000-0000-0000000000f1', 'finanzas@demo.cl');
insert into staff (user_id, nombre, rol) values
  ('00000000-0000-0000-0000-0000000000ad', 'Admin Demo', 'admin'),
  ('00000000-0000-0000-0000-0000000000f1', 'Finanzas Demo', 'finanzas');
insert into empresas (id, rut, razon_social) values
  ('aaaaaaaa-0000-0000-0000-000000000001', '76000001-9', 'EMPRESA DEMO A SPA'),
  ('bbbbbbbb-0000-0000-0000-000000000002', '76000002-7', 'EMPRESA DEMO B LTDA');
insert into miembros_empresa values
  ('aaaaaaaa-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'titular', now()),
  ('bbbbbbbb-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000b', 'titular', now());
insert into notas_empresa (empresa_id, nota) values ('aaaaaaaa-0000-0000-0000-000000000001', 'nota interna');

-- Cotizaciones emitidas de prueba (como superusuario, sin pasar por la API)
insert into cotizaciones (id, empresa_id, borrador)
select ('c0000000-0000-0000-0000-00000000000' || x)::uuid, e, '{"comuna":"Santiago"}'
from (values ('a', 'aaaaaaaa-0000-0000-0000-000000000001'::uuid), ('b', 'bbbbbbbb-0000-0000-0000-000000000002'::uuid)) v(x, e);
select set_config('rios.emitiendo', 'si', false);
update cotizaciones set folio = siguiente_folio_cotizacion(), estado = 'emitida', snapshot = '{}',
  subtotal_neto = 25000, descuento_neto = 0, despacho_neto = 0, neto_afecto = 25000, tasa_iva = 0.19, iva = 4750, total = 29750,
  fecha_emision = current_date, valida_hasta = current_date + 15, emitida_en = now(); -- vigente siempre, sin depender del día en que se ejecute la prueba
select set_config('rios.emitiendo', '', false);

insert into pedidos (id, empresa_id, cotizacion_id, idempotency_key, comuna, direccion_texto, fecha_entrega,
  subtotal_neto, descuento_neto, despacho_neto, neto_afecto, tasa_iva, iva, total, condicion_pago, condiciones, creado_por)
values ('d0000000-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-00000000000a',
  'acepta-cot-a', 'Santiago', 'Calle 1', '2026-10-08', 25000, 0, 0, 25000, 0.19, 4750, 29750, 'contado', '{}', 'cliente');

-- ---------- Funciones auxiliares de prueba ----------
create or replace function pg_temp.esperar(cond boolean, msg text) returns void language plpgsql as $$
begin
  if not cond then raise exception 'FALLÓ: %', msg; end if;
  raise notice 'OK: %', msg;
end $$;

create or replace function pg_temp.falla(sql text, msg text) returns void language plpgsql as $$
begin
  begin
    execute sql;
  exception when others then
    raise notice 'OK: % (rechazado: %)', msg, sqlerrm;
    return;
  end;
  raise exception 'FALLÓ: % — la operación debía ser rechazada', msg;
end $$;

set client_min_messages = notice;

-- =====================================================================
-- 1. Integridad (como superusuario)
-- =====================================================================
select pg_temp.esperar((select count(*) from cobertura_comunas) = 52, 'semilla: las 52 comunas de la RM registradas');
select pg_temp.esperar((select count(*) from cobertura_comunas where activa) = 36, 'semilla: 36 comunas con reparto (informadas el 26-10-2026)');
select pg_temp.esperar((select bool_and(activa) from cobertura_comunas where comuna in ('Buin', 'María Pinto', 'Peñaflor', 'Padre Hurtado', 'Ñuñoa', 'Vitacura')), 'semilla: Buin, María Pinto, Peñaflor, Padre Hurtado, Ñuñoa y Vitacura con cobertura');
select pg_temp.esperar((select not bool_or(activa) from cobertura_comunas where comuna in ('Talagante', 'Paine', 'Melipilla', 'El Bosque', 'La Pintana', 'San Joaquín', 'San Ramón', 'Tiltil')), 'semilla: comunas fuera de la lista quedan sin cobertura');
select pg_temp.esperar((select bool_and(costo_despacho_neto = 0) from cobertura_comunas), 'semilla: despacho sin costo');

-- Migración de cobertura sobre una base existente (antes: las 52 activas). Debe dejar 36, sin borrar filas, dos veces igual.
update cobertura_comunas set activa = true;
\ir ../migrations/20261026000001_cobertura_reparto.sql
\ir ../migrations/20261026000001_cobertura_reparto.sql
select pg_temp.esperar((select count(*) from cobertura_comunas) = 52 and (select count(*) from cobertura_comunas where activa) = 36
  and (select string_agg(comuna, ',' order by comuna) from cobertura_comunas where not activa)
      = 'Alhué,Calera de Tango,Curacaví,El Bosque,El Monte,Isla de Maipo,La Pintana,Melipilla,Paine,Pirque,San Joaquín,San José de Maipo,San Pedro,San Ramón,Talagante,Tiltil',
  'migración de cobertura: deja 36 comunas activas en una base existente, sin borrar filas y repetible');
select pg_temp.esperar((select count(*) from auditoria where accion = 'cobertura_reparto_2026_10_26') = 2
  and (select (detalle ->> 'desactivadas')::int from auditoria where accion = 'cobertura_reparto_2026_10_26' order by id limit 1) = 16
  and (select (detalle ->> 'desactivadas')::int from auditoria where accion = 'cobertura_reparto_2026_10_26' order by id desc limit 1) = 0,
  'migración de cobertura: queda registrada en la auditoría (16 desactivadas la primera vez, 0 la segunda)');
select pg_temp.esperar((select precio_neto from productos where sku = 'BID-20' and not es_precio_demo) = 2500, 'semilla: recarga 20 L para empresas $2.500 neto (26-10-2026)');
select pg_temp.esperar((select precio_neto from productos where sku = 'BID-10' and not es_precio_demo) = 1600, 'semilla: recarga 10 L para empresas $1.600 neto (26-10-2026)');
select pg_temp.esperar((select retornable and precio_envase_neto = 2500 and precio_domicilio = 2500 and precio_envase_domicilio = 2600 from productos where sku = 'BID-20')
  and (select retornable and precio_envase_neto = 2100 and precio_domicilio = 1600 and precio_envase_domicilio = 2100 from productos where sku = 'BID-10'),
  'semilla: envases retornables; precios a domicilio finales (20 L $2.500, +$2.600 envase; 10 L $1.600, +$2.100 envase)');
select pg_temp.esperar((select precio_domicilio is null from productos where sku = 'DIS-SOB'), 'semilla: dispensadores sin precio a domicilio (por confirmar)');
select pg_temp.esperar((select dias_entrega = '{1,2,3,4,5}' and hora_inicio_entrega = 8 and hora_fin_entrega = 18 and calendario_confirmado and pedido_minimo_unidades = 10
  and horario_reparto -> '6' is null and horario_atencion_telefonica -> '6' is null
  and horario_reparto -> '1' ->> 'inicio' = '08:30' and horario_reparto -> '5' ->> 'fin' = '17:30'
  and horario_atencion_telefonica = horario_reparto and zona_horaria = 'America/Santiago' from configuracion),
  'semilla: atención y reparto L-V 08:30-17:30 (sin sábado; días derivados del horario), zona America/Santiago, mínimo empresas 10');
select pg_temp.esperar((select count(*) from fechas_sin_entrega where fecha between '2026-10-27' and '2027-12-31') = 21
  and exists (select 1 from fechas_sin_entrega where fecha = '2027-06-28') and exists (select 1 from fechas_sin_entrega where fecha = '2027-09-17'),
  'feriados nacionales de Chile cargados (resto de 2026 y 2027, con los trasladados a lunes)');
select pg_temp.esperar((select unidades_minimas = 4 and despachar_con_pago_pendiente and deposito_direccion = 'Manantiales 6059, Quinta Normal' from configuracion_domicilio),
  'domicilio: mínimo 4 bidones, despacho con pago pendiente, salida desde Manantiales 6059');
select pg_temp.esperar((select banco = 'BancoEstado' and numero_cuenta = '5070112215' and rut_titular = '77169576-0' and correo_pagos = 'mrios@riosdemanantiales.cl' from configuracion_cotizacion),
  'datos bancarios reales para transferencias');
select pg_temp.esperar((select count(*) = 1 and min(capacidad_unidades) = 120 and bool_and(repartidor_id is null) from vehiculos), 'un vehículo de 120 bidones, aún sin repartidor');
select pg_temp.falla($$update configuracion set horario_reparto = '{"8":{"inicio":"09:00","fin":"10:00"}}'$$, 'horario con un día inexistente rechazado');
select pg_temp.falla($$update configuracion set horario_reparto = '{"1":{"inicio":"18:00","fin":"09:00"}}'$$, 'horario que termina antes de empezar rechazado');
select pg_temp.falla($$update configuracion set horario_reparto = '{}'$$, 'no se puede dejar sin días de reparto');
-- Corte por día (L-V hasta las 17:30) con 24 h de anticipación; sin sábados, domingos ni feriados.
select pg_temp.esperar(primera_fecha_entrega('2027-01-07 17:00-03'::timestamptz) = '2027-01-08'
  and primera_fecha_entrega('2027-01-07 17:45-03'::timestamptz) = '2027-01-11',
  'primera fecha con 24 h de anticipación y la hora de término del día (17:30): el jueves 17:45 pasa al lunes');
select pg_temp.esperar(primera_fecha_entrega('2027-01-08 17:45-03'::timestamptz) = '2027-01-11'
  and primera_fecha_entrega('2027-01-09 10:00-03'::timestamptz) = '2027-01-11',
  'viernes después de las 17:30 y sábado: la primera entrega es el lunes (no hay reparto sábado ni domingo)');
select pg_temp.esperar(primera_fecha_entrega('2027-06-25 18:00-04'::timestamptz) = '2027-06-29'
  and siguiente_dia_operativo('2027-06-25') = '2027-06-29' and not es_dia_operativo('2027-06-28'),
  'lunes feriado (28-06-2027): un pedido del viernes después de las 17:30 y el siguiente día operativo pasan al martes');
select pg_temp.esperar(not es_dia_operativo('2027-01-09') and not es_dia_operativo('2027-01-10') and es_dia_operativo('2027-01-08')
  and motivo_dia_no_operativo('2027-01-09') = 'No hay atención ni reparto los sábados'
  and motivo_dia_no_operativo('2027-06-28') like 'Feriado:%' and motivo_dia_no_operativo('2027-01-08') is null,
  'sábados, domingos y feriados no son operativos, con su motivo');
select pg_temp.esperar(primera_fecha_entrega('2026-12-07 10:00-03'::timestamptz) = '2026-12-09', 'un feriado (8 de diciembre) se salta');
select pg_temp.esperar((select bool_and(es_precio_demo) from productos where categoria = 'dispensador'), 'semilla: precios de dispensadores siguen marcados como demo');
select pg_temp.esperar((select count(*) from historial_precios) = 6, 'historial de precios registrado al crear productos');
select pg_temp.esperar((select folio from cotizaciones where id = 'c0000000-0000-0000-0000-00000000000a') ~ '^COT-\d{4}-\d{6}$', 'folio de cotización con formato COT-AAAA-NNNNNN');

select pg_temp.falla($$insert into pedidos (empresa_id, cotizacion_id, idempotency_key, comuna, direccion_texto, fecha_entrega,
  subtotal_neto, descuento_neto, despacho_neto, neto_afecto, tasa_iva, iva, total, condicion_pago, condiciones, creado_por)
  values ('aaaaaaaa-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-00000000000a', 'acepta-cot-a', 'Santiago', 'x',
  '2026-10-08', 1, 0, 0, 1, 0.19, 0, 1, 'x', '{}', 'x')$$,
  'reintento con la misma clave de idempotencia no crea un pedido duplicado');
select pg_temp.falla($$insert into pedidos (empresa_id, cotizacion_id, idempotency_key, comuna, direccion_texto, fecha_entrega,
  subtotal_neto, descuento_neto, despacho_neto, neto_afecto, tasa_iva, iva, total, condicion_pago, condiciones, creado_por)
  values ('aaaaaaaa-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-00000000000a', 'otra-clave', 'Santiago', 'x',
  '2026-10-08', 1, 0, 0, 1, 0.19, 0, 1, 'x', '{}', 'x')$$,
  'una cotización no puede generar dos pedidos');
select pg_temp.falla($$update cotizaciones set total = total + 1 where id = 'c0000000-0000-0000-0000-00000000000a'$$,
  'los montos de una cotización emitida no se pueden modificar');
select pg_temp.falla($$insert into cotizaciones (empresa_id, borrador, estado) values ('aaaaaaaa-0000-0000-0000-000000000001', '{}', 'emitida')$$,
  'no se puede crear una cotización directamente como emitida');
select pg_temp.falla($$insert into cotizaciones (empresa_id, borrador, subtotal_neto, descuento_neto, despacho_neto, neto_afecto, tasa_iva, iva, total)
  values ('aaaaaaaa-0000-0000-0000-000000000001', '{}', 100, 0, 0, 100, 0.19, 19, 999)$$,
  'total incoherente con neto + IVA es rechazado');

-- Facturación
select pg_temp.falla($$insert into facturas (empresa_id, pedido_id, neto, iva, total, estado, origen, idempotency_key)
  values ('aaaaaaaa-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-00000000000a', 25000, 4750, 29750, 'emitida', 'proveedor', 'fac-1')$$,
  'no se puede marcar una factura como emitida sin folio SII del proveedor');
insert into facturas (id, empresa_id, pedido_id, neto, iva, total, estado, origen, idempotency_key)
  values ('f0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-00000000000a',
  25000, 4750, 29750, 'solicitada', 'proveedor', 'fac-pedido-a');
select pg_temp.falla($$insert into facturas (empresa_id, pedido_id, neto, iva, total, estado, origen, idempotency_key)
  values ('aaaaaaaa-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-00000000000a', 25000, 4750, 29750, 'solicitada', 'proveedor', 'fac-pedido-a')$$,
  'reintento de emisión con la misma clave no duplica la factura');
select pg_temp.falla($$insert into facturas (empresa_id, pedido_id, neto, iva, total, estado, origen, idempotency_key)
  values ('aaaaaaaa-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-00000000000a', 25000, 4750, 29750, 'solicitada', 'proveedor', 'otra')$$,
  'un pedido no puede tener dos facturas activas');
update facturas set estado = 'fallida', ultimo_error = 'timeout proveedor', intentos = 1 where id = 'f0000000-0000-0000-0000-000000000001';
insert into facturas (empresa_id, pedido_id, neto, iva, total, estado, origen, idempotency_key)
  values ('aaaaaaaa-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-00000000000a', 25000, 4750, 29750, 'solicitada', 'proveedor', 'fac-pedido-a-r2');
select pg_temp.esperar(true, 'tras una emisión fallida se puede reintentar con un nuevo intento');

-- Pagos
select pg_temp.falla($$insert into pagos (empresa_id, pedido_id, monto, medio, estado)
  values ('aaaaaaaa-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-00000000000a', 29750, 'transferencia', 'verificado')$$,
  'un pago no puede quedar verificado sin un responsable de staff');
insert into pagos (empresa_id, pedido_id, monto, medio, comprobante_path)
  values ('aaaaaaaa-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-00000000000a', 29750, 'transferencia', 'aaaaaaaa-0000-0000-0000-000000000001/comprobantes/x.jpg');
select pg_temp.esperar((select estado from pagos limit 1) = 'por_verificar', 'un comprobante subido queda "por verificar", no pagado');
select pg_temp.esperar((select estado_pago from pedidos where id = 'd0000000-0000-0000-0000-00000000000a') = 'pendiente', 'el pedido sigue con pago pendiente');

-- Auditoría inmutable
insert into auditoria (actor, accion, entidad) values ('sistema', 'prueba', 'test');
select pg_temp.falla($$delete from auditoria where true$$, 'la auditoría no se puede borrar');

-- =====================================================================
-- 2. Aislamiento entre clientes (como cliente A, rol authenticated)
-- =====================================================================
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);

select pg_temp.esperar((select count(*) from empresas) = 1, 'cliente A ve solo su empresa');
select pg_temp.esperar((select count(*) from empresas where rut = '76000002-7') = 0, 'cliente A no ve la empresa B buscándola por RUT');
select pg_temp.esperar((select count(*) from cotizaciones) = 0, 'cliente A no ve cotizaciones (gestión exclusiva del propietario)');
select pg_temp.esperar((select count(*) from cotizaciones where id = 'c0000000-0000-0000-0000-00000000000b') = 0, 'cliente A no puede leer la cotización de B por id');
select pg_temp.esperar((select count(*) from pedidos) = 1, 'cliente A ve solo sus pedidos');
select pg_temp.esperar((select count(*) from notas_empresa) = 0, 'cliente A no ve notas internas');
select pg_temp.esperar((select count(*) from auditoria) = 0, 'cliente A no ve la auditoría');
select pg_temp.esperar((select count(*) from productos) = 6, 'catálogo visible para clientes');

update empresas set credito_autorizado = true where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select pg_temp.esperar((select not credito_autorizado from empresas), 'cliente A no puede autorizarse crédito');
update cotizaciones set estado = 'aceptada' where true;
reset role;
select pg_temp.esperar((select bool_and(estado = 'emitida') from cotizaciones), 'cliente A no puede cambiar el estado de cotizaciones');
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
update pedidos set estado_pago = 'pagado' where true;
select pg_temp.esperar((select estado_pago from pedidos) = 'pendiente', 'cliente A no puede marcar su pedido como pagado');
select pg_temp.falla($$update productos set precio_neto = 1 where true$$, 'cliente A: la base rechaza modificar productos');
reset role;
select pg_temp.esperar((select min(precio_neto) from productos) > 1, 'cliente A no puede cambiar precios');
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);

insert into direcciones (empresa_id, direccion, comuna) values ('aaaaaaaa-0000-0000-0000-000000000001', 'Av. Demo 123', 'Santiago');
select pg_temp.esperar(true, 'cliente A puede registrar direcciones de su empresa');
select pg_temp.falla($$insert into direcciones (empresa_id, direccion, comuna) values ('bbbbbbbb-0000-0000-0000-000000000002', 'x', 'Santiago')$$,
  'cliente A no puede crear direcciones en la empresa B');
select pg_temp.falla($$insert into staff (user_id, nombre, rol) values ('00000000-0000-0000-0000-00000000000a', 'yo', 'admin')$$,
  'cliente A no puede promoverse a administrador');
select pg_temp.falla($$insert into miembros_empresa values ('bbbbbbbb-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000a', 'titular', now())$$,
  'cliente A no puede unirse a la empresa B');

-- Visitante anónimo
reset role;
set role anon;
select set_config('request.jwt.claim.sub', '', false);
select pg_temp.esperar((select count(*) from empresas) = 0, 'visitante anónimo no ve empresas');
select pg_temp.esperar((select count(*) from cotizaciones) = 0, 'visitante anónimo no ve cotizaciones');
select pg_temp.esperar((select count(*) from productos) = 6, 'visitante anónimo ve el catálogo');

-- =====================================================================
-- 3. Roles de staff
-- =====================================================================
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f1', false);
select pg_temp.esperar((select count(*) from empresas) = 2, 'finanzas ve todas las empresas');
select pg_temp.falla($$update productos set precio_neto = 3000 where sku = 'BID-20'$$, 'finanzas: la base rechaza modificar productos');
reset role;
select pg_temp.esperar((select precio_neto from productos where sku = 'BID-20') = 2500, 'finanzas no puede cambiar precios (solo admin)');

set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000ad', false);
-- Etapa 5.4: solo el propietario modifica el catálogo, y solo mediante funciones (ver verificacion_productos.sql).
select pg_temp.falla($$update productos set precio_neto = 2700 where sku = 'BID-20'$$, 'el personal (aunque sea admin) ya no modifica precios directamente');
reset role;
select pg_temp.esperar((select precio_neto from productos where sku = 'BID-20') = 2500, 'el precio no cambió');

\ir verificacion_portal.sql
\ir verificacion_pedidos.sql
\ir verificacion_ventas.sql
\ir verificacion_cambio_fecha.sql
\ir verificacion_empresa.sql
\ir verificacion_atribucion.sql
\ir verificacion_productos.sql

\echo '=== TODAS LAS VERIFICACIONES DE BASE DE DATOS PASARON ==='
