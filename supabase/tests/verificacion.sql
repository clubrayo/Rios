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
  fecha_emision = '2026-10-07', valida_hasta = '2026-10-22', emitida_en = now();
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
select pg_temp.esperar((select count(*) from cobertura_comunas) = 52, 'semilla: 52 comunas de la RM con cobertura');
select pg_temp.esperar((select precio_neto from productos where sku = 'BID-20' and not es_precio_demo) = 2650, 'semilla: bidón 20 L con precio real $2.650 neto');
select pg_temp.esperar((select precio_neto from productos where sku = 'BID-10' and not es_precio_demo) = 1900, 'semilla: bidón 10 L con precio real $1.900 neto');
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
select pg_temp.falla($$delete from auditoria$$, 'la auditoría no se puede borrar');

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
update productos set precio_neto = 1 where true;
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
update productos set precio_neto = 3000 where sku = 'BID-20';
reset role;
select pg_temp.esperar((select precio_neto from productos where sku = 'BID-20') = 2650, 'finanzas no puede cambiar precios (solo admin)');

set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000ad', false);
update productos set precio_neto = 2700 where sku = 'BID-20';
reset role;
select pg_temp.esperar((select precio_neto from productos where sku = 'BID-20') = 2700, 'admin puede cambiar precios');
select pg_temp.esperar((select count(*) from historial_precios hp join productos p on p.id = hp.producto_id
  where p.sku = 'BID-20' and hp.cambiado_por = '00000000-0000-0000-0000-0000000000ad') = 1, 'el cambio de precio queda en el historial con su autor');

\ir verificacion_portal.sql

\echo '=== TODAS LAS VERIFICACIONES DE BASE DE DATOS PASARON ==='
