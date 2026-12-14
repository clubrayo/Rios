-- =====================================================================
-- 8. Pedidos de empresa desde cotizaciones aceptadas.
--    Se incluye desde verificacion.sql (misma sesión y funciones auxiliares).
-- =====================================================================
\set ON_ERROR_STOP on
reset role;
select set_config('request.jwt.claim.sub', '', false);

insert into empresas (id, tipo, razon_social, nombre_contacto, telefono, canal_origen)
  values ('eeeeeeee-0000-0000-0000-0000000000e9', 'empresa', 'Oficinas Demo SpA', 'Ana Soto', '+56 9 2222 3333', 'correo');

-- Fecha futura de reparto (no depende del día en que corra la prueba).
select siguiente_dia_operativo(hoy_negocio() + 2) as d_emp, siguiente_dia_operativo(siguiente_dia_operativo(hoy_negocio() + 2)) as d_emp2 \gset
select (select d from generate_series(hoy_negocio() + 1, hoy_negocio() + 14, interval '1 day') g(d) where extract(isodow from d) = 6 limit 1)::date as sab_emp \gset

-- Cotización emitida de prueba (como administrador de la base, igual que en las otras verificaciones).
create or replace function pg_temp.cot_emitida(p_id uuid, p_indicada boolean, p_fecha date, p_comuna text, p_dir text, p_tel text) returns void
language plpgsql as $$
begin
  insert into cotizaciones (id, empresa_id, borrador) values (p_id, 'eeeeeeee-0000-0000-0000-0000000000e9', '{}');
  perform set_config('rios.emitiendo', 'si', false);
  update cotizaciones set folio = siguiente_folio_cotizacion(), estado = 'emitida',
    snapshot = jsonb_build_object(
      'version', 1,
      'destinatario', jsonb_build_object('tipo', 'empresa', 'razonSocial', 'Oficinas Demo SpA', 'nombreContacto', 'Ana Soto',
                                         'correo', 'ana@oficinas.cl', 'telefono', p_tel, 'direccion', null, 'comuna', p_comuna),
      'lineas', '[{"sku":"BID-20","nombre":"Bidón 20 L","cantidad":20,"precioUnitarioNeto":5000,"descuentoPorcentaje":5,"descuentoNeto":5000,"totalLineaNeto":95000}]'::jsonb,
      'totales', '{"subtotalNeto":100000,"descuentoNeto":5000,"despachoNeto":0,"netoAfecto":95000,"tasaIva":0.19,"iva":18050,"total":113050}'::jsonb,
      'entrega', jsonb_build_object('comuna', p_comuna, 'direccion', p_dir, 'fechaEntrega', p_fecha, 'fechaIndicada', p_indicada,
                                    'ventana', '08:30 a 17:30', 'frecuencia', 'puntual'),
      'condiciones', '{"condicionPago":"Transferencia contra entrega","observaciones":"Portería por calle lateral"}'::jsonb),
    subtotal_neto = 100000, descuento_neto = 5000, despacho_neto = 0, neto_afecto = 95000, tasa_iva = 0.19, iva = 18050, total = 113050,
    fecha_emision = hoy_negocio(), valida_hasta = hoy_negocio() + 15, emitida_en = now()
  where id = p_id;
  perform set_config('rios.emitiendo', '', false);
end $$;

select pg_temp.cot_emitida('c0000000-0000-0000-0000-0000000000a1', true,  :'d_emp', 'Providencia', 'Av. Providencia 1234, of. 501', '+56 9 2222 3333');
select pg_temp.cot_emitida('c0000000-0000-0000-0000-0000000000a2', false, :'d_emp', 'Santiago', 'Huérfanos 1000', '+56 9 2222 3333');
select pg_temp.cot_emitida('c0000000-0000-0000-0000-0000000000a3', true,  :'d_emp', 'Santiago', null, null);
select pg_temp.cot_emitida('c0000000-0000-0000-0000-0000000000a4', true,  :'d_emp', 'San Ramón', 'Calle Uno 100', '+56 9 2222 3333');

-- ---------- 8.1 Aceptada con fecha y datos válidos: pedido creado al aceptar ----------
set role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000000aa');
select cambiar_estado_cotizacion('c0000000-0000-0000-0000-0000000000a1', 'aceptada');
reset role;
select id as pe1 from pedidos_domicilio where cotizacion_id = 'c0000000-0000-0000-0000-0000000000a1' \gset
select pg_temp.esperar((select origen = 'empresa' and confirmacion = 'confirmado' and metodo_confirmacion = 'cotizacion'
    and fecha_programada = :'d_emp'::date and estado = 'SOLICITADO' and comuna = 'Providencia'
    and direccion = 'Av. Providencia 1234, of. 501' and solicitante_telefono = '+56922223333' and solicitante_nombre = 'Oficinas Demo SpA'
    and destinatario_nombre = 'Ana Soto' and neto = 95000 and iva = 18050 and total = 113050 and vendedor_id is null
    from pedidos_domicilio where id = :'pe1'),
  'aceptar una cotización con fecha crea el pedido empresa confirmado, en la fecha indicada y con los montos de la cotización');
select pg_temp.esperar((select count(*) = 1 and sum(cantidad * unidades_carga) = 20 from lineas_pedido_domicilio where pedido_id = :'pe1'),
  'el pedido empresa copia las líneas y su carga para el reparto');
select pg_temp.esperar((select count(*) from comisiones where pedido_id = :'pe1') = 0, 'un pedido empresa no genera comisión');
select pg_temp.esperar(exists (select 1 from eventos_cotizacion where cotizacion_id = 'c0000000-0000-0000-0000-0000000000a1' and tipo = 'pedido_creado')
  and exists (select 1 from eventos_pedido where pedido_id = :'pe1' and tipo = 'creado' and detalle ->> 'origen' = 'empresa'),
  'queda registrado en el historial de la cotización y del pedido');
select pg_temp.esperar(:'pe1'::uuid in (select pedido_id from paradas) is false
  and exists (select 1 from pedidos_domicilio where id = :'pe1' and fecha_programada = :'d_emp'::date and confirmacion = 'confirmado'),
  'el pedido empresa queda listo para la planificación de su fecha (confirmado, sin ruta aún)');

set role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000000aa');
select pg_temp.falla($$select programar_pedido_empresa('c0000000-0000-0000-0000-0000000000a1', siguiente_dia_operativo(hoy_negocio() + 5))$$,
  'una cotización que ya tiene pedido no genera otro');
-- El pedido empresa usa el mismo cambio de fecha que los demás pedidos.
select reprogramar_pedido(:'pe1', :'d_emp2', 'La empresa pidió otro día');
reset role;
select pg_temp.esperar((select fecha_programada = :'d_emp2'::date and origen = 'empresa' from pedidos_domicilio where id = :'pe1'),
  'el pedido empresa se reprograma con el flujo normal y conserva su origen');
select pg_temp.falla(format($$update pedidos_domicilio set cotizacion_id = null where id = '%s'$$, :'pe1'), 'la cotización de origen no se puede cambiar');

-- ---------- 8.2 Sin fecha indicada: queda por programar ----------
set role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000000aa');
select cambiar_estado_cotizacion('c0000000-0000-0000-0000-0000000000a2', 'aceptada');
select cambiar_estado_cotizacion('c0000000-0000-0000-0000-0000000000a3', 'aceptada');
select cambiar_estado_cotizacion('c0000000-0000-0000-0000-0000000000a4', 'aceptada');
select pg_temp.esperar(not exists (select 1 from pedidos_domicilio where cotizacion_id in
    ('c0000000-0000-0000-0000-0000000000a2', 'c0000000-0000-0000-0000-0000000000a3', 'c0000000-0000-0000-0000-0000000000a4')),
  'sin fecha indicada, sin dirección o teléfono, o en una comuna sin reparto, no se crea el pedido');
select pg_temp.esperar((select count(*) from cotizaciones_por_programar() where id::text like 'c0000000-0000-0000-0000-0000000000a%') = 3
  and (select not fecha_indicada from cotizaciones_por_programar() where id = 'c0000000-0000-0000-0000-0000000000a2')
  and (select motivo from cotizaciones_por_programar() where id = 'c0000000-0000-0000-0000-0000000000a3') = 'Falta la dirección de entrega.'
  and (select motivo from cotizaciones_por_programar() where id = 'c0000000-0000-0000-0000-0000000000a4') like 'La comuna San Ramón%',
  'las cotizaciones aceptadas sin pedido aparecen por programar, con el motivo');
select pg_temp.falla(format($$select programar_pedido_empresa('c0000000-0000-0000-0000-0000000000a2', '%s')$$, :'sab_emp'),
  'no se programa un pedido empresa en sábado');
select pg_temp.falla($$select programar_pedido_empresa('c0000000-0000-0000-0000-0000000000a2', hoy_negocio() - 1)$$,
  'no se programa un pedido empresa en una fecha pasada');
select pg_temp.esperar((programar_pedido_empresa('c0000000-0000-0000-0000-0000000000a2', :'d_emp') ->> 'ok')::boolean,
  'Mauricio indica la fecha y se crea el pedido empresa');
select pg_temp.falla(format($$select programar_pedido_empresa('c0000000-0000-0000-0000-0000000000a3', '%s')$$, :'d_emp'),
  'sin dirección ni teléfono no se crea el pedido');
select pg_temp.esperar((programar_pedido_empresa('c0000000-0000-0000-0000-0000000000a3', :'d_emp', '+56 9 4444 5555', 'Moneda 900, piso 3') ->> 'ok')::boolean,
  'Mauricio completa dirección y teléfono al programar');
select pg_temp.falla(format($$select programar_pedido_empresa('c0000000-0000-0000-0000-0000000000a4', '%s')$$, :'d_emp'),
  'una comuna sin reparto activo no genera pedido');
select pg_temp.esperar((select array_agg(id::text) from cotizaciones_por_programar() where id::text like 'c0000000-0000-0000-0000-0000000000a%') = array['c0000000-0000-0000-0000-0000000000a4'], 'solo queda por programar la cotización de la comuna sin reparto');
reset role;
select pg_temp.esperar((select direccion = 'Moneda 900, piso 3' and solicitante_telefono = '+56944445555' from pedidos_domicilio
    where cotizacion_id = 'c0000000-0000-0000-0000-0000000000a3'),
  'el pedido usa la dirección y el teléfono que indicó Mauricio');

-- ---------- 8.3 Permisos ----------
set role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000000b1');
select pg_temp.esperar((select count(*) from pedidos_domicilio where origen = 'empresa') = 0, 'un vendedor no ve los pedidos de empresa');
select pg_temp.falla($$select programar_pedido_empresa('c0000000-0000-0000-0000-0000000000a4', hoy_negocio() + 3)$$, 'un vendedor no puede programar pedidos de empresa');
select pg_temp.falla($$select * from cotizaciones_por_programar()$$, 'un vendedor no ve las cotizaciones por programar');
select pg_temp.como('00000000-0000-0000-0000-0000000000b9');
select pg_temp.falla($$select * from cotizaciones_por_programar()$$, 'un usuario cualquiera no ve las cotizaciones por programar');
reset role;
select set_config('request.jwt.claim.sub', '', false);
