-- =====================================================================
-- 5. Pedidos a domicilio, calendario, planificación y cierres (Etapa 4)
--    Se incluye desde verificacion.sql (misma sesión y funciones auxiliares).
--    Las fechas se calculan relativas a hoy para que la prueba sirva cualquier día.
-- =====================================================================
reset role;
select set_config('request.jwt.claim.sub', '', false);
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000e1', 'repartidor1@demo.cl'),
  ('00000000-0000-0000-0000-0000000000e2', 'repartidor2@demo.cl');

-- Calendario de prueba: todos los días operativos 08:30-17:30 y sin los feriados reales de las próximas semanas
-- (la sección 1 ya verificó que están cargados); luego se agregan feriados de prueba.
update configuracion set horario_reparto = '{"1":{"inicio":"08:30","fin":"17:30"},"2":{"inicio":"08:30","fin":"17:30"},"3":{"inicio":"08:30","fin":"17:30"},"4":{"inicio":"08:30","fin":"17:30"},"5":{"inicio":"08:30","fin":"17:30"},"6":{"inicio":"08:30","fin":"17:30"},"7":{"inicio":"08:30","fin":"17:30"}}';
select pg_temp.esperar((select dias_entrega = '{1,2,3,4,5,6,7}' from configuracion), 'los días de reparto se derivan del horario por día');
delete from fechas_sin_entrega where fecha between current_date and current_date + 30;
update cobertura_comunas set costo_despacho_neto = 3000 where comuna = 'Lampa';
update productos set precio_neto = 2500 where sku = 'BID-20'; -- la sección 3 lo cambió para probar permisos
insert into repartidores (id, user_id, nombre) values
  ('aaaa0000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000e1', 'Repartidor Uno'),
  ('aaaa0000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000e2', 'Repartidor Dos');
insert into vehiculos (id, nombre, capacidad_unidades, repartidor_id) values
  ('cccc0000-0000-0000-0000-000000000001', 'Camioneta 1', 30, 'aaaa0000-0000-0000-0000-0000000000e1'),
  ('cccc0000-0000-0000-0000-000000000002', 'Camioneta 2', 10, 'aaaa0000-0000-0000-0000-0000000000e2');

-- Fecha D: primer día disponible para pedidos.
select primera_fecha_entrega() as d \gset
select (:'d'::date - 1) as hoy_menos \gset

-- Crea un pedido como visitante anónimo. Devuelve el JSON de respuesta.
create or replace function pg_temp.esperar(cond boolean, msg text, detalle text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FALLÓ: % — %', msg, detalle; end if;
  raise notice 'OK: %', msg;
end $$;

create or replace function pg_temp.pedido(clave text, extra jsonb) returns jsonb language sql as $$
  select crear_pedido_domicilio(jsonb_build_object(
    'idempotencyKey', clave, 'solicitanteNombre', 'Ana Solicitante', 'solicitanteTelefono', '+56 9 1111 0001',
    'mismoReceptor', true, 'direccion', 'Av. Siempre Viva 742', 'comuna', 'Santiago', 'medioPago', 'transferencia',
    'fechaEntrega', current_setting('prueba.d'), 'lineas', '[{"productoId":"bid-20","cantidad":4}]'::jsonb) || extra);
$$;
select set_config('prueba.d', :'d', false);

-- ---------- 5.1 Visitante: cotización y pedido sin cuenta ----------
set role anon;
select pg_temp.esperar((select count(*) from fechas_disponibles(10) where disponible) >= 5 and (select min(fecha) from fechas_disponibles(10)) = :'d'::date,
  'el formulario ofrece fechas habilitadas desde la primera con anticipación suficiente');
select pg_temp.esperar((cotizar_pedido_domicilio('[{"productoId":"bid-20","cantidad":4,"precioUnitario":1,"precioUnitarioNeto":1}]', 'santiago') ->> 'total')::int = 10000,
  'cálculo en la base: 4 recargas de 20 L a domicilio = $10.000 con IVA incluido (ignora precios enviados por el cliente)');
select pg_temp.esperar((select (c ->> 'neto')::int = 8403 and (c ->> 'iva')::int = 1597 and (c ->> 'preciosConIva')::boolean
  from cotizar_pedido_domicilio('[{"productoId":"bid-20","cantidad":4}]', 'Santiago') c),
  'el IVA se informa como desglose del precio final: $10.000 = $8.403 neto + $1.597 IVA');
select pg_temp.esperar((cotizar_pedido_domicilio('[{"productoId":"bid-10","cantidad":4}]', 'Lampa') ->> 'despachoNeto')::int = 3000
  and (cotizar_pedido_domicilio('[{"productoId":"bid-10","cantidad":4}]', 'Lampa') ->> 'total')::int = 4 * 1600 + 3000 + 570,
  'un despacho configurado por comuna (neto) se suma con su IVA');
select pg_temp.esperar(not (cotizar_pedido_domicilio('[{"productoId":"bid-20","cantidad":3}]', 'Santiago') ->> 'ok')::boolean
  and (cotizar_pedido_domicilio('[{"productoId":"bid-20","cantidad":3}]', 'Santiago') -> 'errores' ->> 0) like '%mínimo a domicilio es de 4 bidones%'
  and (cotizar_pedido_domicilio('[{"productoId":"bid-20","cantidad":2},{"productoId":"bid-10","cantidad":2}]', 'Santiago') ->> 'total')::int = 8200,
  'mínimo a domicilio de 4 bidones de cualquier formato (2 de 20 L + 2 de 10 L = $8.200)');
select pg_temp.esperar(not (cotizar_pedido_domicilio('[{"productoId":"dis-sob","cantidad":1}]', 'Santiago') ->> 'ok')::boolean,
  'un producto con precio de demostración no se vende a domicilio');
select pg_temp.esperar(not (cotizar_pedido_domicilio('[{"productoId":"bid-20","cantidad":4}]', 'Rancagua') ->> 'ok')::boolean,
  'comuna sin cobertura rechazada');
select pg_temp.esperar(not (cotizar_pedido_domicilio('[{"productoId":"bid-20","cantidad":4}]', 'Talagante') ->> 'ok')::boolean
  and (cotizar_pedido_domicilio('[{"productoId":"bid-20","cantidad":4}]', 'buin') ->> 'ok')::boolean
  and (cotizar_pedido_domicilio('[{"productoId":"bid-20","cantidad":4}]', 'MARIA PINTO') ->> 'ok')::boolean,
  'pedidos solo en comunas con reparto: Talagante rechazada; Buin y María Pinto aceptadas (sin importar tildes)');
select pg_temp.esperar(not (cotizar_pedido_domicilio('[{"productoId":"bid-20","cantidad":1.5}]', 'Santiago') ->> 'ok')::boolean
  and not (cotizar_pedido_domicilio('[{"productoId":"bid-20"}]', 'Santiago') ->> 'ok')::boolean
  and not (cotizar_pedido_domicilio('[{"productoId":"bid-20","cantidad":1},{"productoId":"bid-20","cantidad":2}]', 'Santiago') ->> 'ok')::boolean,
  'cantidades no enteras, faltantes o productos repetidos se rechazan');

-- Pedido con solicitante y destinatario distintos
select pg_temp.pedido('10000000-0000-0000-0000-000000000001', jsonb_build_object(
  'mismoReceptor', false, 'destinatarioNombre', 'Bruno Receptor', 'destinatarioTelefono', '9 2222 0002',
  'referencias', 'Casa esquina, reja verde', 'instrucciones', 'Tocar el timbre dos veces', 'total', 1, 'comuna', 'SANTIAGO')) as r1 \gset
select pg_temp.esperar((:'r1'::jsonb ->> 'numero') ~ '^PD-\d{4}-\d{6}$' and length(:'r1'::jsonb ->> 'token') = 48,
  'pedido sin cuenta: número único y token de seguimiento');
select pg_temp.esperar((:'r1'::jsonb ->> 'total')::int = 10000, 'el total guardado es el calculado por la base, no el enviado (total: 1)');
select pg_temp.esperar((select count(*) from pedidos_domicilio) = 0 and (select count(*) from lineas_pedido_domicilio) = 0
  and (select count(*) from comprobantes_pago) = 0 and (select count(*) from rutas) = 0 and (select count(*) from paradas) = 0,
  'un visitante no ve pedidos, líneas, comprobantes, rutas ni paradas');
select pg_temp.esperar(consultar_pedido_publico(:'r1'::jsonb ->> 'numero', 'token-falso') is null,
  'sin el token correcto no se puede consultar un pedido');
select pg_temp.esperar(consultar_pedido_publico(:'r1'::jsonb ->> 'numero', :'r1'::jsonb ->> 'token') ->> 'estado' = 'SOLICITADO',
  'con su token, el cliente ve el estado de su propio pedido');
select pg_temp.esperar((pg_temp.pedido('10000000-0000-0000-0000-000000000001', '{}') ->> 'numero') = :'r1'::jsonb ->> 'numero'
  and (pg_temp.pedido('10000000-0000-0000-0000-000000000001', '{}') ->> 'repetido')::boolean,
  'un reenvío con la misma clave no duplica el pedido');
reset role;
select pg_temp.esperar((select count(*) from pedidos_domicilio) = 1, 'existe un solo pedido tras los reintentos');
select pg_temp.esperar((select solicitante_nombre <> destinatario_nombre and solicitante_telefono = '+56911110001'
  and destinatario_telefono = '+56922220002' and not mismo_receptor and comuna = 'Santiago'
  and referencias = 'Casa esquina, reja verde' and estado = 'SOLICITADO' and confirmacion = 'pendiente' and pago_estado = 'pendiente'
  from pedidos_domicilio where numero = :'r1'::jsonb ->> 'numero'),
  'solicitante y destinatario se guardan por separado, con teléfonos normalizados; el pedido queda SOLICITADO y sin confirmar');
select pg_temp.esperar((select token_hash <> convert_to(:'r1'::jsonb ->> 'token', 'UTF8') from pedidos_tokens limit 1), 'el token se guarda solo como hash');
select pg_temp.esperar((select p.precios_con_iva and p.subtotal_final = 10000 and p.envases_final = 0 and p.total = 10000 and p.neto = 8403 and p.iva = 1597
  and l.precio_unitario_final = 2500 and l.total_final = 10000 and l.envases_entregados = 4 and l.retornable
  from pedidos_domicilio p join lineas_pedido_domicilio l on l.pedido_id = p.id where p.numero = :'r1'::jsonb ->> 'numero'),
  'el pedido guarda precios finales por línea y el desglose neto/IVA');

set role anon;
select pg_temp.pedido('10000000-0000-0000-0000-000000000002', '{"solicitanteTelefono":"+56 9 3333 0003"}') as r2 \gset
reset role;
select pg_temp.esperar((select destinatario_nombre = solicitante_nombre and destinatario_telefono = solicitante_telefono
  from pedidos_domicilio where numero = :'r2'::jsonb ->> 'numero'), '“Quien solicita también recibe” copia los datos del solicitante');

set role anon;
select pg_temp.falla($$select pg_temp.pedido('10000000-0000-0000-0000-000000000009', '{"solicitanteTelefono":"123"}')$$, 'teléfono no válido rechazado');
select pg_temp.falla(format($$select pg_temp.pedido('10000000-0000-0000-0000-00000000000a', '{"fechaEntrega":"%s"}')$$, :'hoy_menos'),
  'fecha anterior a la anticipación mínima rechazada');
select pg_temp.falla($$select pg_temp.pedido('10000000-0000-0000-0000-00000000000b', '{"medioPago":"cripto"}')$$, 'medio de pago no configurado rechazado');
select pg_temp.pedido('10000000-0000-0000-0000-000000000003', '{"solicitanteTelefono":"+56 9 4444 0004"}');
select pg_temp.pedido('10000000-0000-0000-0000-000000000004', '{"solicitanteTelefono":"+56 9 4444 0004"}');
select pg_temp.pedido('10000000-0000-0000-0000-000000000005', '{"solicitanteTelefono":"+56 9 4444 0004"}');
select pg_temp.falla($$select pg_temp.pedido('10000000-0000-0000-0000-000000000006', '{"solicitanteTelefono":"+56 9 4444 0004"}')$$,
  'límite de pedidos pendientes por teléfono (anti abuso)');
reset role;

-- Envases retornables (reglas reales): recambio obligatorio o compra del envase nuevo
set role anon;
select pg_temp.esperar((cotizar_pedido_domicilio('[{"productoId":"bid-20","cantidad":4,"envasesEntregados":4}]', 'Santiago') ->> 'total')::int = 10000
  and (cotizar_pedido_domicilio('[{"productoId":"bid-20","cantidad":4}]', 'Santiago') ->> 'envases')::int = 0,
  'recambio: entrega sus envases vacíos (si no lo indica, se asume recambio)');
select pg_temp.esperar((select (c ->> 'envases')::int = 5200 and (c ->> 'total')::int = 15200 and (c -> 'lineas' -> 0 ->> 'envasesComprados')::int = 2
  from cotizar_pedido_domicilio('[{"productoId":"bid-20","cantidad":4,"envasesEntregados":2}]', 'Santiago') c),
  'sin envase: recarga + envase nuevo = $5.100 por bidón de 20 L');
select pg_temp.esperar((cotizar_pedido_domicilio('[{"productoId":"bid-10","cantidad":4,"envasesEntregados":0}]', 'Santiago') ->> 'total')::int = 4 * 3700,
  'sin envase: recarga + envase nuevo = $3.700 por bidón de 10 L');
select pg_temp.esperar(not (cotizar_pedido_domicilio('[{"productoId":"bid-20","cantidad":4,"envasesEntregados":5}]', 'Santiago') ->> 'ok')::boolean,
  'no se pueden entregar más envases que bidones pedidos');
reset role;
update productos set precio_envase_domicilio = null where sku = 'BID-10';
set role anon;
select pg_temp.esperar(not (cotizar_pedido_domicilio('[{"productoId":"bid-10","cantidad":4,"envasesEntregados":1}]', 'Santiago') ->> 'ok')::boolean,
  'si no se vende el envase, hay que entregar uno vacío por bidón');
reset role;
update productos set precio_envase_domicilio = 2100 where sku = 'BID-10';

-- ---------- 5.2 Comprobante pendiente de revisión ----------
set role anon;
select pg_temp.falla(format($$select subir_comprobante('%s', 'x', 'c.jpg', 'image/jpeg', '/9j/4AAQSkZJRgA=')$$, :'r1'::jsonb ->> 'numero'),
  'subir comprobante sin el token correcto es rechazado');
select pg_temp.falla(format($$select subir_comprobante('%s', '%s', 'c.jpg', 'image/jpeg', 'aG9sYQ==')$$, :'r1'::jsonb ->> 'numero', :'r1'::jsonb ->> 'token'),
  'un archivo que no es imagen ni PDF es rechazado aunque declare image/jpeg');
select pg_temp.esperar(not (subir_comprobante(:'r1'::jsonb ->> 'numero', :'r1'::jsonb ->> 'token', 'transferencia.jpg', 'image/jpeg', '/9j/4AAQSkZJRgA=', 10000) ->> 'repetido')::boolean,
  'el cliente sube su comprobante con su token');
select pg_temp.esperar((subir_comprobante(:'r1'::jsonb ->> 'numero', :'r1'::jsonb ->> 'token', 'otra.jpg', 'image/jpeg', '/9j/4AAQSkZJRgA=') ->> 'repetido')::boolean,
  'el mismo archivo subido dos veces no se duplica');
select pg_temp.esperar((select count(*) from comprobantes_pago) = 0, 'el visitante no puede leer comprobantes (almacenamiento privado)');
reset role;
select pg_temp.esperar((select pago_estado = 'en_revision' and confirmacion = 'pendiente' from pedidos_domicilio where numero = :'r1'::jsonb ->> 'numero')
  and (select estado from comprobantes_pago limit 1) = 'pendiente',
  'cargar un comprobante NO aprueba el pago ni confirma el pedido: queda en revisión');

-- ---------- 5.3 Revisión, confirmación telefónica y permisos ----------
set role authenticated;
select pg_temp.como('00000000-0000-0000-0000-00000000000a'); -- cliente registrado cualquiera
select pg_temp.esperar((select count(*) from pedidos_domicilio) = 0, 'un cliente registrado no ve pedidos a domicilio');
select pg_temp.falla($$select confirmar_pedido_telefono((select id from pedidos_domicilio limit 1), 'hola')$$, 'un cliente no puede confirmar pedidos');
select pg_temp.como('00000000-0000-0000-0000-0000000000e1'); -- repartidor sin rutas aún
select pg_temp.esperar((select count(*) from pedidos_domicilio) = 0, 'un repartidor sin asignaciones no ve pedidos');
reset role;
select id as comp from comprobantes_pago limit 1 \gset
select id as pid1 from pedidos_domicilio where numero = :'r1'::jsonb ->> 'numero' \gset
set role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000000e1');
select pg_temp.falla(format($$select revisar_comprobante('%s', true, 10000, 'ok')$$, :'comp'), 'un repartidor no puede aprobar pagos');
select pg_temp.falla(format($$select confirmar_pedido_telefono('%s', 'confirmo')$$, :'pid1'), 'un repartidor no puede confirmar pedidos');

select pg_temp.como('00000000-0000-0000-0000-0000000000aa'); -- propietario
select pg_temp.falla(format($$select revisar_comprobante('%s', true, null, 'ok')$$, :'comp'), 'aprobar exige el monto verificado');
select revisar_comprobante(:'comp', true, 10000, 'Transferencia verificada en cartola');
select pg_temp.esperar((select confirmacion = 'confirmado' and metodo_confirmacion = 'comprobante' and pago_estado = 'pagado' and monto_pagado = 10000
  and confirmado_por = '00000000-0000-0000-0000-0000000000aa' from pedidos_domicilio where numero = :'r1'::jsonb ->> 'numero'),
  'al aprobar el comprobante, el pedido queda confirmado y pagado, con quién lo aprobó');

select id as p2 from pedidos_domicilio where numero = :'r2'::jsonb ->> 'numero' \gset
select pg_temp.falla(format($$select confirmar_pedido_telefono('%s', '')$$, :'p2'), 'la confirmación telefónica exige una nota');
select confirmar_pedido_telefono(:'p2', 'Hablé con Ana a las 10:15, confirma la entrega');
select pg_temp.esperar((select confirmacion = 'confirmado' and metodo_confirmacion = 'telefono' and pago_estado = 'pendiente'
  from pedidos_domicilio where id = :'p2'), 'confirmación telefónica: pedido confirmado con pago pendiente');
select pg_temp.esperar((select tipo from eventos_pedido where pedido_id = :'p2' order by id desc limit 1) = 'confirmado_telefono',
  'la confirmación telefónica queda en el historial');

-- ---------- 5.4 Planificación: excluye no confirmados, sin duplicados ----------
select id as p1 from pedidos_domicilio where numero = :'r1'::jsonb ->> 'numero' \gset
reset role;
select pg_temp.como('');
set role anon;
select pg_temp.pedido('10000000-0000-0000-0000-000000000007', '{"solicitanteTelefono":"+56 9 5555 0007","comuna":"Lampa","lineas":[{"productoId":"bid-10","cantidad":4}]}') as r7 \gset
reset role;
set role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000000aa');
select id as p7 from pedidos_domicilio where numero = :'r7'::jsonb ->> 'numero' \gset
select confirmar_pedido_telefono(:'p7', 'Confirmado por teléfono');
-- Un pedido confirmado y luego anulado
select id as p3 from pedidos_domicilio where idempotency_key = '10000000-0000-0000-0000-000000000003' \gset
select confirmar_pedido_telefono(:'p3', 'Confirmado');
select pg_temp.falla(format($$select anular_pedido('%s', '')$$, :'p3'), 'anular exige motivo');
select anular_pedido(:'p3', 'El cliente desistió');

select planificar_reparto(:'d') as plan1 \gset
select pg_temp.esperar((:'plan1'::jsonb ->> 'asignados')::int = 3, 'la planificación asigna los 3 pedidos confirmados de la fecha', :'plan1');
select pg_temp.esperar(not exists (select 1 from paradas where pedido_id in
  (select id from pedidos_domicilio where confirmacion = 'pendiente' or estado = 'ANULADO')),
  'excluye pedidos sin confirmar y anulados');
select pg_temp.esperar((:'plan1'::jsonb ->> 'sinConfirmar')::int = 2, 'informa los pedidos de la fecha que siguen sin confirmar');
select count(*) as rutas1, (select count(*) from paradas) as paradas1 from rutas where fecha = :'d' \gset
select planificar_reparto(:'d') as plan2 \gset
select pg_temp.esperar((:'plan2'::jsonb ->> 'asignados')::int = 0
  and (select count(*) from rutas where fecha = :'d') = :rutas1 and (select count(*) from paradas) = :paradas1,
  'repetir la planificación no duplica manifiestos ni paradas');
select pg_temp.esperar(:rutas1 = 1, 'los pedidos caben en un vehículo: no se crean manifiestos vacíos');
select pg_temp.esperar((select count(*) from ejecuciones_planificacion where fecha = :'d') = 2, 'cada ejecución queda registrada');

-- Proceso programado con secreto
reset role;
select configurar_secreto_proceso('secreto-de-pruebas-con-al-menos-32-caracteres');
select pg_temp.como('');
set role anon;
select pg_temp.falla(format($$select ejecutar_planificacion_programada('incorrecto', '%s')$$, :'d'), 'el proceso programado exige el secreto');
select ejecutar_planificacion_programada('secreto-de-pruebas-con-al-menos-32-caracteres', :'d') as auto1 \gset
select pg_temp.esperar((:'auto1'::jsonb ->> 'asignados')::int = 0,
  'el proceso programado con el secreto correcto es idempotente', :'auto1');
select pg_temp.esperar((select count(*) from paradas) = 0, 'un visitante no ve paradas');
select pg_temp.falla(format($$select planificar_reparto('%s')$$, :'d'), 'un visitante no puede planificar');
reset role;
select pg_temp.esperar((select count(*) from paradas) = :paradas1 and (select count(*) from ejecuciones_planificacion where origen = 'automatico') = 1,
  'la ejecución automática quedó registrada sin duplicar paradas');

-- ---------- 5.5 Pedido confirmado después de la planificación (después de las 00:30) ----------
select pg_temp.como('');
set role anon;
select pg_temp.pedido('10000000-0000-0000-0000-000000000008', '{"solicitanteTelefono":"+56 9 6666 0008"}') as r8 \gset
reset role;
set role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000000aa');
select id as p8 from pedidos_domicilio where numero = :'r8'::jsonb ->> 'numero' \gset
select confirmar_pedido_telefono(:'p8', 'Confirmado tarde');
select pg_temp.esperar(exists (select 1 from pedidos_sin_asignar(:'d') where id = :'p8'),
  'un pedido confirmado después de planificar aparece como pendiente de asignación');
select id as ruta1 from rutas where fecha = :'d' and vehiculo_id = 'cccc0000-0000-0000-0000-000000000001' \gset
select agregar_a_ruta(:'p8', :'ruta1');
select pg_temp.esperar(not exists (select 1 from pedidos_sin_asignar(:'d') where id = :'p8')
  and (select tipo from eventos_pedido where pedido_id = :'p8' order by id desc limit 1) = 'asignado_ruta',
  'Mauricio lo incorpora manualmente a una ruta, con registro');
select pg_temp.falla(format($$select agregar_a_ruta('%s', '%s')$$, :'p8', :'ruta1'), 'no se puede agregar dos veces a reparto');
select planificar_reparto(:'d');
select pg_temp.esperar((select count(*) from paradas where pedido_id = :'p8') = 1, 'replanificar no lo duplica');
-- Un segundo vehículo para pruebas de permisos
select crear_ruta(:'d', 'cccc0000-0000-0000-0000-000000000002') as ruta2 \gset
select id as parada8 from paradas where pedido_id = :'p8' \gset
select mover_parada(:'parada8', :'ruta2');
select pg_temp.esperar((select ruta_id from paradas where id = :'parada8') = :'ruta2' and (select orden_fuente from rutas where id = :'ruta1') = 'manual',
  'Mauricio reasigna una parada a otra ruta (orden marcado como manual)');
select id as parada1 from paradas where pedido_id = :'p1' \gset
select id as parada2 from paradas where pedido_id = :'p2' \gset
select id as parada7 from paradas where pedido_id = :'p7' \gset
select pg_temp.falla(format($$select reordenar_ruta('%s', array['%s']::uuid[], 'manual')$$, :'ruta1', :'parada1'), 'reordenar exige incluir todas las paradas pendientes');
select reordenar_ruta(:'ruta1', array[:'parada7', :'parada2', :'parada1']::uuid[], 'manual', 'Prioridad Lampa');
select pg_temp.esperar((select array_agg(pedido_id order by orden) from paradas where ruta_id = :'ruta1' and estado = 'pendiente') = array[:'p7', :'p2', :'p1']::uuid[],
  'el orden manual de las paradas se respeta');

-- ---------- 5.6 Permisos y cierre de entregas del repartidor ----------
select pg_temp.como('00000000-0000-0000-0000-0000000000e1');
select pg_temp.esperar((select count(*) from rutas) = 1 and (select id from rutas) = :'ruta1', 'el repartidor 1 solo ve su ruta');
select pg_temp.esperar((select count(*) from pedidos_domicilio) = 3 and not exists (select 1 from pedidos_domicilio where id = :'p8'),
  'el repartidor 1 solo ve los pedidos de su ruta');
select pg_temp.esperar((select count(*) from comprobantes_pago) = 0 and (select count(*) from eventos_pedido) = 0
  and (select count(*) from ejecuciones_planificacion) = 0, 'el repartidor no ve comprobantes, historial interno ni ejecuciones');
select pg_temp.falla(format($$select planificar_reparto('%s')$$, :'d'), 'el repartidor no puede planificar');
select pg_temp.falla(format($$select anular_pedido('%s', 'motivo')$$, :'p1'), 'el repartidor no puede anular pedidos');
select pg_temp.falla(format($$select cerrar_parada('%s', 'ENTREGADO', 'Ana', null, null, null, null, gen_random_uuid())$$, :'parada1'),
  'no se puede cerrar una parada antes de iniciar el reparto');

select pg_temp.como('00000000-0000-0000-0000-0000000000aa');
select iniciar_ruta(:'ruta1');
select iniciar_ruta(:'ruta2');

select pg_temp.como('00000000-0000-0000-0000-0000000000e2');
select pg_temp.falla(format($$select cerrar_parada('%s', 'ENTREGADO', 'Ana', null, null, null, null, gen_random_uuid())$$, :'parada1'),
  'un repartidor no puede cerrar paradas de otra ruta');
select pg_temp.esperar((select count(*) from pedidos_domicilio where id = :'p1') = 0, 'ni ver los pedidos de otro repartidor');

select pg_temp.como('00000000-0000-0000-0000-0000000000e1');
select pg_temp.falla(format($$select cerrar_parada('%s', 'ENTREGADO', '', null, null, null, null, gen_random_uuid())$$, :'parada1'),
  'ENTREGADO exige indicar quién recibió');
select cerrar_parada(:'parada1', 'ENTREGADO', 'Bruno Receptor', null, null, 'Dejado en conserjería', null, '20000000-0000-0000-0000-000000000001') as c1 \gset
select pg_temp.esperar((select estado = 'ENTREGADO' and recibido_por = 'Bruno Receptor' and entregado_en is not null
  and entregado_por = 'aaaa0000-0000-0000-0000-0000000000e1' from pedidos_domicilio where id = :'p1'),
  'ENTREGADO registra fecha y hora real, repartidor y quién recibió');
select pg_temp.esperar((cerrar_parada(:'parada1', 'ENTREGADO', 'Bruno Receptor', null, null, null, null, '20000000-0000-0000-0000-000000000001') ->> 'repetido')::boolean,
  'reintentar el mismo cierre (sin conexión) devuelve el resultado guardado, sin duplicar');
select pg_temp.falla(format($$select cerrar_parada('%s', 'ENTREGADO', 'Otra persona', null, null, null, null, gen_random_uuid())$$, :'parada1'),
  'no se puede marcar ENTREGADO dos veces');
select pg_temp.falla(format($$select revertir_cierre((select id from intentos_entrega where parada_id = '%s'), 'error')$$, :'parada1'),
  'el repartidor no puede corregir cierres');

-- ---------- 5.7 Entrega fallida antes de un feriado y de un día sin reparto ----------
reset role;
-- D+1 es feriado (prueba) y el día de la semana de D+2 no es de reparto => día hábil siguiente = D+3
insert into fechas_sin_entrega (fecha, motivo) values (:'d'::date + 1, 'Feriado de prueba');
update configuracion set horario_reparto = horario_reparto - extract(isodow from :'d'::date + 2)::int::text;
select pg_temp.esperar(siguiente_dia_operativo(:'d') = :'d'::date + 3, 'el día hábil siguiente salta el feriado y el día sin reparto configurados');
set role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000000e1');
select pg_temp.falla(format($$select cerrar_parada('%s', 'NO_ENTREGADO', null, '', null, null, null, gen_random_uuid())$$, :'parada2'),
  'NO_ENTREGADO exige motivo');
select cerrar_parada(:'parada2', 'NO_ENTREGADO', null, 'Nadie en el domicilio', null, null, null, '20000000-0000-0000-0000-000000000002') as c2 \gset
select pg_temp.esperar((:'c2'::jsonb ->> 'nuevaFecha')::date = :'d'::date + 3, 'NO_ENTREGADO reprograma para el día hábil siguiente', :'c2');
reset role;
select pg_temp.esperar((select estado = 'SOLICITADO' and fecha_programada = :'d'::date + 3 and confirmacion = 'confirmado' and metodo_confirmacion = 'telefono'
  from pedidos_domicilio where id = :'p2'), 'el pedido vuelve a SOLICITADO para la nueva fecha sin perder su confirmación');
select pg_temp.esperar((select estado from paradas where id = :'parada2') = 'no_entregado'
  and (select resultado from intentos_entrega where parada_id = :'parada2') = 'NO_ENTREGADO'
  and exists (select 1 from eventos_pedido where pedido_id = :'p2' and tipo = 'NO_ENTREGADO'),
  'el intento fallido y el evento NO_ENTREGADO quedan en el historial');
set role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000000aa');
select pg_temp.esperar(not exists (select 1 from pedidos_sin_asignar(:'d') where id = :'p2'), 'el pedido reprogramado ya no figura para la fecha original');
select planificar_reparto(:'d'::date + 3);
select planificar_reparto(:'d'::date + 3);
select pg_temp.esperar((select count(*) from paradas where pedido_id = :'p2' and estado = 'pendiente') = 1
  and (select count(*) from paradas where pedido_id = :'p2') = 2,
  'el pedido reprogramado entra una sola vez en la ruta de la nueva fecha y conserva su parada anterior');

-- ---------- 5.8 Cambio de fecha ----------
select id as ruta3 from rutas where fecha = :'d'::date + 3 \gset
select id as parada2b from paradas where pedido_id = :'p2' and estado = 'pendiente' \gset
select iniciar_ruta(:'ruta3');
select pg_temp.como('00000000-0000-0000-0000-0000000000e1');
select pg_temp.falla(format($$select cerrar_parada('%s', 'CAMBIO_DE_FECHA', null, 'Cliente pide otro día', '%s', null, null, gen_random_uuid())$$,
  :'parada2b', :'d'::date + 1), 'CAMBIO_DE_FECHA rechaza un feriado');
select pg_temp.falla(format($$select cerrar_parada('%s', 'CAMBIO_DE_FECHA', null, '', '%s', null, null, gen_random_uuid())$$,
  :'parada2b', :'d'::date + 4), 'CAMBIO_DE_FECHA exige motivo');
select cerrar_parada(:'parada2b', 'CAMBIO_DE_FECHA', null, 'Cliente pide otro día', :'d'::date + 4, null, null, '20000000-0000-0000-0000-000000000003');
reset role;
select pg_temp.esperar((select estado = 'SOLICITADO' and fecha_programada = :'d'::date + 4 and confirmacion = 'confirmado' from pedidos_domicilio where id = :'p2')
  and (select count(*) from intentos_entrega where pedido_id = :'p2') = 2
  and exists (select 1 from eventos_pedido where pedido_id = :'p2' and tipo = 'CAMBIO_DE_FECHA' and (detalle ->> 'a')::date = :'d'::date + 4),
  'CAMBIO_DE_FECHA reprograma, registra el evento y conserva ambos intentos');
set role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000000aa');
select pg_temp.falla(format($$select reprogramar_pedido('%s', '%s', 'x')$$, :'p7', :'d'::date + 5), 'reprogramar desde el portal exige motivo');
select pg_temp.falla(format($$select reprogramar_pedido('%s', '%s', 'Cliente pidió otro día')$$, :'p7', :'d'::date + 1), 'reprogramar desde el portal valida el calendario (feriado)');
select reprogramar_pedido(:'p7', :'d'::date + 4, 'El cliente llamó para cambiar la fecha');
select pg_temp.esperar((select estado from paradas where pedido_id = :'p7' order by creado_en desc limit 1) = 'retirada'
  and (select fecha_programada from pedidos_domicilio where id = :'p7') = :'d'::date + 4,
  'reprogramar retira el pedido de su ruta pendiente y lo deja para la nueva fecha');

-- ---------- 5.9 Corrección de cierres y anulación (solo propietario) ----------
select id as intento1 from intentos_entrega where parada_id = :'parada1' \gset
select pg_temp.falla(format($$select revertir_cierre('%s', '')$$, :'intento1'), 'corregir un cierre exige motivo');
select revertir_cierre(:'intento1', 'Se marcó entregado por error');
select pg_temp.esperar((select estado = 'SOLICITADO' and recibido_por is null from pedidos_domicilio where id = :'p1')
  and (select estado from paradas where id = :'parada1') = 'pendiente'
  and (select revertido_por from intentos_entrega where id = :'intento1') = '00000000-0000-0000-0000-0000000000aa',
  'la corrección reabre la parada y queda auditada con su autor');
select pg_temp.como('00000000-0000-0000-0000-0000000000e1');
select pg_temp.esperar((cerrar_parada(:'parada1', 'ENTREGADO', 'Bruno', null, null, null, null, '20000000-0000-0000-0000-000000000004') ->> 'ok')::boolean,
  'tras la corrección, la parada se puede cerrar de nuevo');
select pg_temp.como('00000000-0000-0000-0000-0000000000aa');
select anular_pedido(:'p8', 'Duplicado de otro pedido');
select pg_temp.esperar((select estado from paradas where id = :'parada8') = 'retirada' and (select estado from pedidos_domicilio where id = :'p8') = 'ANULADO',
  'anular retira el pedido de su reparto pendiente');
reset role;
select pg_temp.falla($$delete from eventos_pedido$$, 'ni un administrador de la base puede borrar el historial de pedidos');
select pg_temp.esperar((select count(*) from intentos_entrega) = 4, 'se conservan todos los intentos de entrega (incluido el corregido)');
update configuracion set horario_reparto = '{"1":{"inicio":"08:30","fin":"17:30"},"2":{"inicio":"08:30","fin":"17:30"},"3":{"inicio":"08:30","fin":"17:30"},"4":{"inicio":"08:30","fin":"17:30"},"5":{"inicio":"08:30","fin":"17:30"},"6":{"inicio":"09:00","fin":"14:00"}}';
reset role;
