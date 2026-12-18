-- =====================================================================
-- 10. Etapa 5.4: administración de productos.
--     Se incluye desde verificacion.sql al final (usa vendedores y helpers de secciones anteriores).
-- =====================================================================
\set ON_ERROR_STOP on
reset role;
select set_config('request.jwt.claim.sub', '', false);

-- Estado de partida
select pg_temp.esperar((select count(*) = 3 and bool_and(activa) from categorias_producto)
  and (select cuenta_minimo_bidones from categorias_producto where codigo = 'bidon')
  and not (select cuenta_minimo_bidones from categorias_producto where codigo = 'dispensador'),
  'las tres categorías existentes quedan creadas; solo bidones cuenta para el mínimo');
select pg_temp.esperar((select bool_and(venta_empresas and venta_domicilio) from productos where sku in ('BID-20', 'BID-10', 'DIS-SOB')),
  'los productos existentes siguen disponibles para empresas y domicilio');
select pg_temp.esperar((select column_default from information_schema.columns where table_name = 'productos' and column_name = 'venta_domicilio') = 'false'
  and (select column_default from information_schema.columns where table_name = 'productos' and column_name = 'venta_empresas') = 'false',
  'un producto nuevo parte sin canal');

-- Datos de un producto (formato del formulario)
create or replace function pg_temp.prod(extra jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object('sku', 'BOT-500', 'nombre', 'Botella 500 ml', 'descripcion', 'Agua purificada en botella.', 'presentacion', '500 ml',
    'categoria', 'accesorio', 'ventaEmpresas', false, 'ventaDomicilio', false, 'esPrecioDemo', false, 'retornable', false,
    'controlaStock', false, 'stockDisponible', 0, 'precioNeto', 700, 'precioDomicilio', 900, 'precioEnvaseNeto', null,
    'precioEnvaseDomicilio', null, 'unidadesCarga', 0.05) || extra;
$$;

-- ---------- 10.1 Permisos ----------
set role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000000b1');
select pg_temp.falla($$select crear_producto(pg_temp.prod(), gen_random_uuid())$$, 'un vendedor no crea productos');
select pg_temp.falla($$update productos set precio_domicilio = 1 where sku = 'BID-20'$$, 'un vendedor no cambia precios directamente');
select pg_temp.falla($$select cambiar_estado_producto((select id from productos where sku = 'BID-20'), false)$$, 'un vendedor no deshabilita productos');
select pg_temp.falla($$select guardar_categoria('nueva', 'Nueva', false, true, 1)$$, 'un vendedor no crea categorías');
select pg_temp.como('00000000-0000-0000-0000-0000000000b9');
select pg_temp.falla($$select actualizar_producto((select id from productos where sku = 'BID-20'), pg_temp.prod('{"sku":"BID-20"}'), now())$$, 'un usuario registrado no modifica productos');
select pg_temp.falla($$insert into productos (sku, nombre, categoria) values ('X-1', 'Intruso', 'bidon')$$, 'nadie inserta productos directamente');
select pg_temp.falla($$delete from productos where sku = 'DIS-USB'$$, 'nadie borra productos directamente');
select pg_temp.falla($$select count(*) from cambios_precio_producto where cambiado_en < now()$$ || ' and false is not null; insert into cambios_precio_producto (producto_id, campo) values (gen_random_uuid(), ''precio_neto'')', 'nadie escribe el historial de precios');
reset role;
set role anon;
select set_config('request.jwt.claim.sub', '', false);
select pg_temp.falla($$select crear_producto(pg_temp.prod(), gen_random_uuid())$$, 'un visitante no crea productos');
reset role;

-- ---------- 10.2 Creación (propietario) ----------
set role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000000aa');
select (crear_producto(pg_temp.prod(), '54000000-0000-0000-0000-000000000001') -> 'producto' ->> 'id') as bot \gset
select pg_temp.esperar((crear_producto(pg_temp.prod(), '54000000-0000-0000-0000-000000000001') ->> 'repetido')::boolean,
  'reenviar el mismo formulario de creación no duplica el producto');
select pg_temp.falla($$select crear_producto(pg_temp.prod('{"nombre":"Otra"}'), gen_random_uuid())$$, 'no se repite un código');
select pg_temp.falla($$select crear_producto(pg_temp.prod('{"sku":"bot-500"}'), gen_random_uuid())$$, 'el código no se repite aunque cambien mayúsculas');
select pg_temp.falla($$select crear_producto(pg_temp.prod('{"sku":"MAL CODIGO"}'), gen_random_uuid())$$, 'código con espacios rechazado');
select pg_temp.falla($$select crear_producto(pg_temp.prod('{"sku":"NEG-1","precioNeto":-5}'), gen_random_uuid())$$, 'precio negativo rechazado');
select pg_temp.falla($$select crear_producto(pg_temp.prod('{"sku":"DEC-1","precioDomicilio":10.5}'), gen_random_uuid())$$, 'precio con decimales rechazado');
select pg_temp.falla($$select crear_producto(pg_temp.prod('{"sku":"ENV-1","precioEnvaseNeto":100}'), gen_random_uuid())$$, 'un producto no retornable no tiene precio de envase');
select pg_temp.falla($$select crear_producto(pg_temp.prod('{"sku":"CAT-1","categoria":"inventada"}'), gen_random_uuid())$$, 'categoría inexistente rechazada');
select pg_temp.falla($$select crear_producto(pg_temp.prod('{"sku":"CAR-1","unidadesCarga":0}'), gen_random_uuid())$$, 'carga cero rechazada');
select pg_temp.falla($$select crear_producto(pg_temp.prod('{"sku":"EMP-1","ventaEmpresas":true,"precioNeto":null}'), gen_random_uuid())$$, 'para empresas se exige precio neto');
reset role;
select pg_temp.esperar((select count(*) from productos where sku = 'BOT-500') = 1 and (select count(*) from productos where sku in ('NEG-1','DEC-1','ENV-1','CAT-1','CAR-1','EMP-1')) = 0,
  'solo se creó el producto válido');
select pg_temp.esperar((select activo and not venta_empresas and not venta_domicilio and presentacion = '500 ml' and categoria = 'accesorio'
    and unidades_carga = 0.05 and clave_creacion = '54000000-0000-0000-0000-000000000001' from productos where id = :'bot'),
  'el producto nuevo queda habilitado pero sin canal');
select pg_temp.esperar((select count(*) from auditoria where accion = 'crear_producto' and entidad_id = :'bot' and actor = 'propietario:00000000-0000-0000-0000-0000000000aa') = 1,
  'la creación queda en la auditoría con el propietario');
select pg_temp.esperar((select count(*) from cambios_precio_producto where producto_id = :'bot' and valor_anterior is null) = 2,
  'los precios iniciales quedan en el historial');

-- Sin canal: no se vende en ningún canal y no se publica.
select set_config('request.jwt.claim.sub', '', false);
set role anon;
select pg_temp.esperar((select count(*) from productos where sku = 'BOT-500') = 0, 'un producto sin canal no se publica');
select pg_temp.esperar(not (cotizar_pedido_domicilio('[{"productoId":"bot-500","cantidad":4}]', 'Santiago') ->> 'ok')::boolean,
  'un producto sin canal domicilio no se puede pedir a domicilio');
reset role;

-- ---------- 10.3 Edición, precios e historial ----------
set role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000000aa');
select actualizado_en as ver from productos where id = :'bot' \gset
select pg_temp.esperar((actualizar_producto(:'bot', pg_temp.prod('{"ventaDomicilio":true,"precioDomicilio":1000,"nombre":"Botella 500 ml sin gas"}'), :'ver') ->> 'ok')::boolean,
  'el propietario publica el producto a domicilio y cambia nombre y precio');
select pg_temp.esperar((actualizar_producto(:'bot', pg_temp.prod('{"ventaDomicilio":true,"precioDomicilio":1000,"nombre":"Botella 500 ml sin gas"}'), :'ver') ->> 'sinCambios')::boolean,
  'reenviar los mismos valores no cambia nada (reintento)');
select pg_temp.falla(format($$select actualizar_producto('%s', pg_temp.prod('{"ventaDomicilio":true,"precioDomicilio":1200}'), '%s')$$, :'bot', :'ver'),
  'un cambio sobre una versión vieja se rechaza (otro cambio llegó antes)');
select pg_temp.falla(format($$select actualizar_producto('%s', pg_temp.prod('{"sku":"OTRO-1"}'), now())$$, :'bot'), 'el código no se puede cambiar');
reset role;
select pg_temp.falla(format($$update productos set sku = 'OTRO-2' where id = '%s'$$, :'bot'), 'el código no cambia ni desde SQL');
select pg_temp.esperar((select valor_anterior = 900 and valor_nuevo = 1000 and cambiado_por = '00000000-0000-0000-0000-0000000000aa'
    from cambios_precio_producto where producto_id = :'bot' and campo = 'precio_domicilio' and valor_anterior is not null),
  'el cambio de precio queda con valor anterior, nuevo, fecha y usuario');
select pg_temp.esperar((select count(*) from cambios_precio_producto where producto_id = :'bot') = 3, 'sin cambios repetidos en el historial');
select pg_temp.esperar((select detalle -> 'cambios' ? 'precio_domicilio' from auditoria where accion = 'actualizar_producto' and entidad_id = :'bot'),
  'la modificación queda en la auditoría con lo que cambió');
select pg_temp.falla($$update cambios_precio_producto set valor_nuevo = 1 where true$$, 'el historial de precios no se modifica');

-- Disponible a domicilio y con precio calculado en el servidor.
select pg_temp.esperar((select (c ->> 'ok')::boolean and (c -> 'lineas' -> 0 ->> 'total')::int = 4000 and (c ->> 'subtotal')::int = 14000 and (c -> 'lineas' -> 0 ->> 'presentacion') = '500 ml'
    from cotizar_pedido_domicilio('[{"productoId":"BOT-500","cantidad":4},{"productoId":"bid-20","cantidad":4}]', 'Santiago') c),
  'el producto nuevo se puede pedir a domicilio con su precio del catálogo');

-- ---------- 10.4 Pedidos con el producto nuevo y conservación del historial ----------
select (select fecha from fechas_disponibles(14) limit 1) as f54 \gset
create or replace function pg_temp.ped54(clave text, tel text, extra jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object('idempotencyKey', clave, 'solicitanteNombre', 'Cliente Catálogo', 'solicitanteTelefono', tel,
    'mismoReceptor', true, 'direccion', 'Av. Matta 500', 'comuna', 'Santiago', 'fechaEntrega', (select fecha from fechas_disponibles(14) limit 1),
    'medioPago', 'transferencia', 'aceptaContacto', true,
    'lineas', '[{"productoId":"bot-500","cantidad":4},{"productoId":"bid-20","cantidad":4}]'::jsonb) || extra;
$$;

-- Precio visto distinto del actual: se avisa y no se crea.
select pg_temp.falla($$select crear_pedido_domicilio(pg_temp.ped54('54000000-0000-0000-0000-0000000000a1', '+56 9 5400 0001', '{"totalMostrado": 13000}'))$$,
  'si el total mostrado no coincide con el precio vigente, se pide revisar');
select pg_temp.esperar(not exists (select 1 from pedidos_domicilio where idempotency_key = '54000000-0000-0000-0000-0000000000a1'), 'y no se crea el pedido');
-- Total correcto (4×1.000 + 4×2.500 + despacho de Santiago).
select (cotizar_pedido_domicilio('[{"productoId":"bot-500","cantidad":4},{"productoId":"bid-20","cantidad":4}]', 'Santiago') ->> 'total')::int as tot54 \gset
select crear_pedido_domicilio(pg_temp.ped54('54000000-0000-0000-0000-0000000000a1', '+56 9 5400 0001', jsonb_build_object('totalMostrado', :tot54))) as rweb54 \gset
select id as pw54 from pedidos_domicilio where idempotency_key = '54000000-0000-0000-0000-0000000000a1' \gset
select pg_temp.esperar((select total = :tot54 from pedidos_domicilio where id = :'pw54')
  and (select precio_unitario_final = 1000 and nombre = 'Botella 500 ml sin gas' and presentacion = '500 ml' from lineas_pedido_domicilio where pedido_id = :'pw54' and sku = 'BOT-500'),
  'pedido web con el producto nuevo: guarda nombre, presentación y precio del momento');

-- Vendedor y propietario (atribuido) también pueden elegirlo.
set role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000000b1');
select crear_pedido_vendedor(pg_temp.ped54('54000000-0000-0000-0000-0000000000a2', '+56 9 5400 0002', jsonb_build_object('totalMostrado', :tot54))) as rv54 \gset
select pg_temp.como('00000000-0000-0000-0000-0000000000aa');
select crear_pedido_propietario(pg_temp.ped54('54000000-0000-0000-0000-0000000000a3', '+56 9 5400 0003', jsonb_build_object('totalMostrado', :tot54)), :'v2') as rp54 \gset
reset role;
select id as pv54 from pedidos_domicilio where idempotency_key = '54000000-0000-0000-0000-0000000000a2' \gset
select id as pp54 from pedidos_domicilio where idempotency_key = '54000000-0000-0000-0000-0000000000a3' \gset
select pg_temp.esperar((select monto from comisiones where pedido_id = :'pv54') = round((select neto from pedidos_domicilio where id = :'pv54') * 0.20)
  and (select vendedor_id = :'v2' and monto = round((select neto from pedidos_domicilio where id = :'pp54') * 0.20) from comisiones where pedido_id = :'pp54'),
  'pedidos de vendedor y de Mauricio atribuidos con el producto nuevo: comisión del 20 % sobre el neto, como antes');
select pg_temp.esperar((select sum(cantidad * unidades_carga) from lineas_pedido_domicilio where pedido_id = :'pv54') = 4 * 0.05 + 4,
  'la carga de reparto usa las unidades de carga del producto');
select monto as com_antes from comisiones where pedido_id = :'pv54' \gset

-- Cambiar el precio y deshabilitar NO cambia lo ya registrado.
set role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000000aa');
select actualizado_en as ver2 from productos where id = :'bot' \gset
select actualizar_producto(:'bot', pg_temp.prod('{"ventaDomicilio":true,"precioDomicilio":1500,"nombre":"Botella nueva"}'), :'ver2');
select pg_temp.esperar((cambiar_estado_producto(:'bot', false) ->> 'ok')::boolean, 'el propietario deshabilita el producto');
select pg_temp.esperar((cambiar_estado_producto(:'bot', false) ->> 'sinCambios')::boolean, 'deshabilitar de nuevo no hace nada');
reset role;
select pg_temp.esperar((select total = :tot54 from pedidos_domicilio where id = :'pw54')
  and (select precio_unitario_final = 1000 and nombre = 'Botella 500 ml sin gas' from lineas_pedido_domicilio where pedido_id = :'pw54' and sku = 'BOT-500')
  and (select monto from comisiones where pedido_id = :'pv54') = :com_antes,
  'los pedidos y comisiones existentes conservan nombre, precio y montos');
select pg_temp.esperar((select count(*) from auditoria where accion = 'deshabilitar_producto' and entidad_id = :'bot') = 1, 'deshabilitar queda en la auditoría');
select pg_temp.esperar(not (cotizar_pedido_domicilio('[{"productoId":"bot-500","cantidad":4},{"productoId":"bid-20","cantidad":4}]', 'Santiago') ->> 'ok')::boolean,
  'un producto deshabilitado ya no se puede pedir');
select pg_temp.esperar((select count(*) from lineas_pedido_domicilio where pedido_id = :'pw54') = 2, 'y sigue visible en el pedido histórico');
-- Se prueba como administrador de la base (sin permisos que lo frenen antes): debe frenarlo la protección.
select pg_temp.falla(format($$delete from productos where id = '%s'$$, :'bot'), 'un producto usado en pedidos no se elimina (ni siquiera desde SQL)');
select pg_temp.falla($$delete from productos where sku = 'BID-10'$$, 'un producto usado en cotizaciones o pedidos de la semilla tampoco');
-- Un producto que nunca se usó sí se puede eliminar desde SQL (por ejemplo, uno creado por error).
insert into productos (sku, nombre, categoria) values ('PRUEBA-BORRAR', 'Producto sin uso', 'accesorio');
delete from productos where sku = 'PRUEBA-BORRAR';
select pg_temp.esperar(not exists (select 1 from productos where sku = 'PRUEBA-BORRAR'), 'un producto sin uso sí se puede eliminar desde SQL');
-- Reintento de un pedido ya creado después del cambio: devuelve el mismo pedido sin comparar precios.
select pg_temp.esperar((crear_pedido_domicilio(pg_temp.ped54('54000000-0000-0000-0000-0000000000a1', '+56 9 5400 0001', jsonb_build_object('totalMostrado', :tot54))) ->> 'repetido')::boolean,
  'reintentar un pedido ya creado no se bloquea por el cambio de precio');
select pg_temp.esperar(exists (select 1 from productos where id = :'bot'), 'el producto sigue existiendo (deshabilitado)');

-- ---------- 10.5 Categorías y mínimo de bidones ----------
set role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000000aa');
select guardar_categoria('botellones', 'Botellones', true, true, 15);
select pg_temp.falla($$select guardar_categoria('Mal Codigo', 'X', true, true, 1)$$, 'código de categoría no válido');
select actualizado_en as ver3 from productos where id = :'bot' \gset
select cambiar_estado_producto(:'bot', true);
select actualizado_en as ver3 from productos where id = :'bot' \gset
select actualizar_producto(:'bot', pg_temp.prod('{"ventaDomicilio":true,"precioDomicilio":1500,"categoria":"botellones","nombre":"Botella nueva"}'), :'ver3');
reset role;
select pg_temp.esperar((select count(*) from auditoria where accion = 'crear_categoria' and entidad_id = 'botellones') = 1, 'crear una categoría queda en la auditoría');
select pg_temp.esperar((cotizar_pedido_domicilio('[{"productoId":"bot-500","cantidad":2},{"productoId":"bid-20","cantidad":2}]', 'Santiago') ->> 'ok')::boolean,
  'una categoría marcada "cuenta para el mínimo" suma bidones (2 + 2 = 4)');
set role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000000aa');
select guardar_categoria('botellones', 'Botellones', false, true, 15);
reset role;
select pg_temp.esperar(not (cotizar_pedido_domicilio('[{"productoId":"bot-500","cantidad":2},{"productoId":"bid-20","cantidad":2}]', 'Santiago') ->> 'ok')::boolean,
  'si no cuenta para el mínimo, 2 bidones no alcanzan');

-- ---------- 10.6 Stock manual ----------
set role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000000aa');
select actualizado_en as ver4 from productos where id = :'bot' \gset
select actualizar_producto(:'bot', pg_temp.prod('{"ventaDomicilio":true,"precioDomicilio":1500,"categoria":"botellones","nombre":"Botella nueva","controlaStock":true,"stockDisponible":3}'), :'ver4');
reset role;
select pg_temp.esperar((cotizar_pedido_domicilio('[{"productoId":"bot-500","cantidad":4},{"productoId":"bid-20","cantidad":4}]', 'Santiago') -> 'errores' ->> 0) like 'Stock insuficiente de Botella nueva%',
  'con control de stock no se vende más de lo disponible');
select pg_temp.esperar((cotizar_pedido_domicilio('[{"productoId":"bot-500","cantidad":3},{"productoId":"bid-20","cantidad":4}]', 'Santiago') ->> 'ok')::boolean,
  'dentro del stock sí se puede pedir');
select pg_temp.esperar((select stock_disponible from productos where id = :'bot') = 3, 'el stock no se descuenta solo (ajuste manual)');

-- ---------- 10.7 Cotización aceptada convertida en pedido: conserva lo pactado ----------
update productos set precio_neto = 9999 where sku = 'BID-20';
select pg_temp.esperar((select total from pedidos_domicilio where cotizacion_id = 'c0000000-0000-0000-0000-0000000000a2') = 113050
  and (select bool_and(precio_unitario_neto = 5000) from lineas_pedido_domicilio l join pedidos_domicilio p on p.id = l.pedido_id where p.cotizacion_id = 'c0000000-0000-0000-0000-0000000000a2'),
  'un pedido de empresa conserva los precios de su cotización aunque cambie el catálogo');
select pg_temp.esperar((select (snapshot -> 'lineas' -> 0 ->> 'precioUnitarioNeto')::int = 5000 from cotizaciones where id = 'c0000000-0000-0000-0000-0000000000a2'),
  'la cotización emitida no cambia');
update productos set precio_neto = 2500 where sku = 'BID-20';
select set_config('request.jwt.claim.sub', '', false);
