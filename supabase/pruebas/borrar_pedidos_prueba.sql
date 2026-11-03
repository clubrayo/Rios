-- =====================================================================
-- BORRA los pedidos creados por supabase/pruebas/pedidos_prueba.sql
-- (los que tienen la observación "PEDIDO DE PRUEBA") y todo lo asociado:
-- líneas, tokens, comprobantes, historial, comisiones (si las hubiera), paradas,
-- intentos de entrega y las rutas que quedan vacías.
--
-- El historial de pedidos es inmutable por diseño; este script desactiva esa
-- protección SOLO durante la transacción y la vuelve a activar al final.
-- Úsalo únicamente para datos de prueba. Revisa el conteo antes de confirmar.
-- =====================================================================
begin;

create temp table _prueba on commit drop as
  select id from pedidos_domicilio where observaciones like 'PEDIDO DE PRUEBA%';
create temp table _rutas on commit drop as
  select distinct ruta_id as id from paradas where pedido_id in (select id from _prueba);

select count(*) as pedidos_a_borrar from _prueba;

alter table eventos_pedido disable trigger eventos_pedido_inmutables;
alter table movimientos_comision disable trigger movimientos_comision_inmutables;
alter table comisiones disable trigger comisiones_no_borrar;

delete from intentos_entrega where pedido_id in (select id from _prueba);
delete from paradas          where pedido_id in (select id from _prueba);
delete from comprobantes_pago where pedido_id in (select id from _prueba);
delete from pedidos_tokens   where pedido_id in (select id from _prueba);
delete from eventos_pedido   where pedido_id in (select id from _prueba);
delete from movimientos_comision where comision_id in (select id from comisiones where pedido_id in (select id from _prueba));
delete from comisiones       where pedido_id in (select id from _prueba);
delete from lineas_pedido_domicilio where pedido_id in (select id from _prueba);
delete from pedidos_domicilio where id in (select id from _prueba);
-- Rutas que solo tenían pedidos de prueba
delete from rutas r where r.id in (select id from _rutas) and not exists (select 1 from paradas pa where pa.ruta_id = r.id);

alter table eventos_pedido enable trigger eventos_pedido_inmutables;
alter table movimientos_comision enable trigger movimientos_comision_inmutables;
alter table comisiones enable trigger comisiones_no_borrar;

commit;
