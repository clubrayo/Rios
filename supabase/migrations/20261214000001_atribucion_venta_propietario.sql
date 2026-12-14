-- Etapa 5.3: pedidos ingresados por el propietario con atribución de venta, y DELETE con WHERE.
-- Incremental: no modifica migraciones aplicadas, pedidos, cotizaciones ni comisiones históricas.

-- =====================================================================
-- 1. DELETE con WHERE en funciones vigentes
--    Supabase puede rechazar un DELETE sin WHERE en llamadas que pasan por la API
--    ("DELETE requires a WHERE clause"). Las dos funciones vaciaban tablas temporales
--    de la propia llamada; `where true` conserva exactamente ese comportamiento.
--    _planificar_reparto se recrea aquí porque corregir la migración 20261103000002
--    no cambia una base donde esa migración ya se aplicó.
-- =====================================================================
create or replace function _ordenar_aproximado(p_ruta uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  r rutas;
  cd configuracion_domicilio;
  cur_lat numeric;
  cur_lng numeric;
  siguiente uuid;
  base int;
  n int := 0;
begin
  select * into r from rutas where id = p_ruta;
  if r.orden_fuente = 'manual' or r.estado <> 'planificada' then return; end if;
  select * into cd from configuracion_domicilio where id = 1;
  select coalesce(max(orden), 0) into base from paradas where ruta_id = p_ruta and estado <> 'pendiente';
  create temp table if not exists _pend (id uuid, lat numeric, lng numeric, comuna text, direccion text, usado boolean) on commit drop;
  delete from _pend where true;
  insert into _pend select pa.id, pd.lat, pd.lng, pd.comuna, pd.direccion, false
    from paradas pa join pedidos_domicilio pd on pd.id = pa.pedido_id where pa.ruta_id = p_ruta and pa.estado = 'pendiente';
  cur_lat := cd.deposito_lat; cur_lng := cd.deposito_lng;
  loop
    if cur_lat is null then
      select id into siguiente from _pend where not usado and lat is not null order by comuna, direccion limit 1;
    else
      select id into siguiente from _pend where not usado and lat is not null
        order by distancia_km(cur_lat, cur_lng, lat, lng), id limit 1;
    end if;
    exit when siguiente is null;
    n := n + 1;
    update paradas set orden = base + n where id = siguiente;
    update _pend set usado = true where id = siguiente returning lat, lng into cur_lat, cur_lng;
  end loop;
  for siguiente in select id from _pend where not usado order by comuna, direccion, id loop
    n := n + 1;
    update paradas set orden = base + n where id = siguiente;
  end loop;
  update rutas set orden_fuente = 'aproximado',
    orden_detalle = case when cd.deposito_lat is null then 'Orden por cercanía entre paradas, sin punto de salida configurado'
                         else 'Orden por cercanía en línea recta desde el punto de salida' end
  where id = p_ruta;
end $$;

create or replace function _planificar_reparto(p_fecha date, p_origen text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  cd configuracion_domicilio;
  ej uuid;
  v record;
  pd record;
  r_id uuid;
  elegido uuid;
  n_asignados int := 0;
  n_sin_asignar int := 0;
  n_sin_confirmar int;
  obs jsonb := '[]'::jsonb;
  tocadas uuid[] := '{}';
  hay_vehiculos boolean;
  no_operativo text;
begin
  if p_fecha is null then raise exception 'Indica la fecha' using errcode = '22023'; end if;
  -- Evita ejecuciones simultáneas para la misma fecha.
  if not pg_try_advisory_xact_lock(hashtext('planificar_reparto'), hashtext(p_fecha::text)) then
    insert into ejecuciones_planificacion (fecha, origen, iniciado_por, estado, terminada_en, observaciones)
      values (p_fecha, p_origen, auth.uid(), 'omitida', now(), '["Otra planificación para esta fecha estaba en curso"]');
    return jsonb_build_object('estado', 'omitida', 'motivo', 'Otra planificación para esta fecha estaba en curso');
  end if;

  -- Día no operativo (fin de semana o feriado): se registra el motivo y no se crea nada.
  no_operativo := motivo_dia_no_operativo(p_fecha);
  if no_operativo is not null then
    insert into ejecuciones_planificacion (fecha, origen, iniciado_por, estado, terminada_en, observaciones, resumen)
      values (p_fecha, p_origen, auth.uid(), 'omitida', now(),
              jsonb_build_array('Día no operativo: ' || no_operativo || '. No se crearon rutas ni se asignaron pedidos.'),
              jsonb_build_object('diaNoOperativo', true, 'motivo', no_operativo,
                                 'pedidosEnLaFecha', (select count(*) from pedidos_domicilio where fecha_programada = p_fecha and estado = 'SOLICITADO')))
      returning id into ej;
    return jsonb_build_object('estado', 'omitida', 'ejecucion', ej, 'motivo', 'Día no operativo: ' || no_operativo,
                              'asignados', 0, 'sinAsignar', 0, 'sinConfirmar', 0, 'observaciones', '[]'::jsonb);
  end if;

  select * into cd from configuracion_domicilio where id = 1;
  insert into ejecuciones_planificacion (fecha, origen, iniciado_por) values (p_fecha, p_origen, auth.uid()) returning id into ej;

  create temp table if not exists _rutas (ruta uuid, vehiculo uuid, repartidor uuid, capacidad numeric, carga numeric, comunas text[]) on commit drop;
  delete from _rutas where true;
  select exists (select 1 from vehiculos ve join repartidores rp on rp.id = ve.repartidor_id where ve.activo and rp.activo) into hay_vehiculos;
  for v in
    select ve.id, ve.capacidad_unidades, ve.repartidor_id from vehiculos ve join repartidores rp on rp.id = ve.repartidor_id
    where ve.activo and rp.activo order by ve.nombre, ve.id
  loop
    select id into r_id from rutas where fecha = p_fecha and vehiculo_id = v.id and estado <> 'anulada';
    if r_id is not null and (select estado from rutas where id = r_id) <> 'planificada' then
      continue;
    end if;
    insert into _rutas
      select r_id, v.id, v.repartidor_id, v.capacidad_unidades,
             coalesce((select sum(carga) from paradas where ruta_id = r_id and estado <> 'retirada'), 0),
             coalesce((select array_agg(distinct pdx.comuna) from paradas px join pedidos_domicilio pdx on pdx.id = px.pedido_id
                       where px.ruta_id = r_id and px.estado <> 'retirada'), '{}');
  end loop;
  if not hay_vehiculos then obs := obs || '"No hay vehículos activos con repartidor asignado"'::jsonb; end if;

  for pd in
    select p.id, p.numero, p.comuna, carga_pedido(p.id) as carga
    from pedidos_domicilio p
    where p.fecha_programada = p_fecha and p.estado = 'SOLICITADO' and p.confirmacion = 'confirmado'
      and (cd.despachar_con_pago_pendiente or p.pago_estado = 'pagado')
      and not exists (select 1 from paradas x where x.pedido_id = p.id and x.estado = 'pendiente')
    order by p.comuna, p.creado_en, p.id
  loop
    elegido := null;
    select vehiculo into elegido from _rutas where pd.comuna = any(comunas) and capacidad - carga >= pd.carga
      order by capacidad - carga desc, vehiculo limit 1;
    if elegido is null then
      select vehiculo into elegido from _rutas where capacidad - carga >= pd.carga order by capacidad - carga desc, vehiculo limit 1;
    end if;
    if elegido is not null then
      select ruta into r_id from _rutas where vehiculo = elegido;
      if r_id is null then
        insert into rutas (fecha, numero, vehiculo_id, repartidor_id, ejecucion_id)
          values (p_fecha, _numero_ruta(p_fecha), elegido, (select repartidor from _rutas where vehiculo = elegido), ej)
          returning id into r_id;
        update _rutas set ruta = r_id where vehiculo = elegido;
      end if;
      elegido := r_id;
    end if;
    if elegido is null then
      n_sin_asignar := n_sin_asignar + 1;
      obs := obs || jsonb_build_array(format('%s sin vehículo con capacidad suficiente (carga %s)', pd.numero, pd.carga));
      continue;
    end if;
    insert into paradas (ruta_id, pedido_id, fecha, orden, carga)
      values (elegido, pd.id, p_fecha, coalesce((select max(orden) from paradas where ruta_id = elegido), 0) + 1, pd.carga)
      on conflict do nothing;
    if found then
      update _rutas set carga = carga + pd.carga, comunas = array_append(comunas, pd.comuna) where ruta = elegido;
      tocadas := array_append(tocadas, elegido);
      n_asignados := n_asignados + 1;
      insert into eventos_pedido (pedido_id, tipo, detalle, actor, actor_tipo)
        values (pd.id, 'asignado_ruta', jsonb_build_object('ruta', elegido, 'fecha', p_fecha, 'origen', p_origen), auth.uid(), case when p_origen = 'automatico' then 'sistema' else actor_actual() end);
    end if;
  end loop;

  for r_id in select distinct unnest(tocadas) loop
    perform _ordenar_aproximado(r_id);
  end loop;

  select count(*) into n_sin_confirmar from pedidos_domicilio
    where fecha_programada = p_fecha and estado = 'SOLICITADO' and confirmacion = 'pendiente';
  if n_sin_confirmar > 0 then obs := obs || jsonb_build_array(format('%s pedido(s) para esta fecha siguen sin confirmar y no se incluyeron', n_sin_confirmar)); end if;
  if (select count(*) from pedidos_domicilio where fecha_programada = p_fecha and estado = 'SOLICITADO' and confirmacion = 'confirmado'
        and pago_estado <> 'pagado' and not cd.despachar_con_pago_pendiente) > 0 then
    obs := obs || '"Hay pedidos confirmados con pago pendiente que no se incluyeron (configuración: no despachar con pago pendiente)"'::jsonb;
  end if;

  update ejecuciones_planificacion set estado = case when jsonb_array_length(obs) = 0 then 'ok' else 'con_observaciones' end,
    terminada_en = now(), asignados = n_asignados, sin_asignar = n_sin_asignar, sin_confirmar = n_sin_confirmar, observaciones = obs,
    resumen = jsonb_build_object('rutas', (select count(*) from rutas where fecha = p_fecha and estado <> 'anulada'),
                                 'paradasPendientes', (select count(*) from paradas where fecha = p_fecha and estado = 'pendiente'))
  where id = ej;
  return jsonb_build_object('estado', 'ok', 'ejecucion', ej, 'asignados', n_asignados, 'sinAsignar', n_sin_asignar,
                            'sinConfirmar', n_sin_confirmar, 'observaciones', obs);
end $$;

-- =====================================================================
-- 2. Quién ingresó el pedido (separado de a quién se atribuye la venta)
--    origen / vendedor_id: atribución de la venta (ya existían).
--    creado_por: usuario que lo ingresó (ya existía).
--    ingresado_por: rol con que se ingresó. Los pedidos anteriores quedan en null (no se reescriben).
-- =====================================================================
alter table pedidos_domicilio
  add column ingresado_por text check (ingresado_por in ('cliente', 'vendedor', 'propietario')),
  add constraint pedidos_dom_ingreso check (ingresado_por is distinct from 'vendedor' or origen = 'vendedor');
comment on column pedidos_domicilio.ingresado_por is
  'Rol de quien ingresó el pedido: cliente (web), vendedor o propietario. La venta se atribuye según origen y vendedor_id.';

-- La atribución y el ingreso son inmutables (también para el propietario).
create or replace function proteger_atribucion_pedido() returns trigger
language plpgsql as $$
begin
  if new.vendedor_id is distinct from old.vendedor_id or new.origen is distinct from old.origen
     or new.creado_por is distinct from old.creado_por or new.ingresado_por is distinct from old.ingresado_por then
    raise exception 'La atribución del pedido no se puede cambiar' using errcode = '42501';
  end if;
  return new;
end $$;

-- Mismas reglas de comisión (tasa, base, estimada/ganada/reversa); solo el texto del movimiento
-- indica si la venta la atribuyó el propietario.
create or replace function crear_comision_pedido() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  cfg configuracion_comisiones;
  v_base bigint;
  v_id uuid;
begin
  if new.vendedor_id is null then return new; end if;
  select * into cfg from configuracion_comisiones where id = 1;
  v_base := base_comision(new, cfg.base);
  insert into comisiones (pedido_id, vendedor_id, tasa, base_tipo, base_monto, monto, pedido_creado_en)
    values (new.id, new.vendedor_id, cfg.tasa, cfg.base, v_base, round(v_base * cfg.tasa), new.creado_en)
    on conflict (pedido_id) do nothing
    returning id into v_id;
  if v_id is not null then
    insert into movimientos_comision (comision_id, tipo, estado_anterior, estado_nuevo, motivo, detalle)
      values (v_id, 'estimada', null, 'estimada',
              case when new.ingresado_por = 'propietario' then 'Venta atribuida al vendedor por el propietario' else 'Pedido ingresado por el vendedor' end,
              jsonb_build_object('tasa', cfg.tasa, 'base', cfg.base, 'baseMonto', v_base, 'monto', round(v_base * cfg.tasa))
                || case when new.ingresado_por is not null then jsonb_build_object('ingresadoPor', new.ingresado_por) else '{}'::jsonb end);
  end if;
  return new;
end $$;

-- Creación común, ahora con el rol de quien ingresa.
create or replace function _crear_pedido_domicilio(p jsonb, p_vendedor uuid, p_origen text, p_ingreso text) returns jsonb
language plpgsql volatile security definer set search_path = public, extensions as $$
declare
  cd configuracion_domicilio;
  c configuracion;
  v_key uuid;
  existente pedidos_domicilio;
  cot jsonb;
  v_tel_s text;
  v_tel_d text;
  v_mismo boolean;
  v_fecha date;
  v_motivo text;
  v_medio text;
  v_medios text[];
  v_lat numeric;
  v_lng numeric;
  v_token text;
  v_id uuid;
  v_numero text;
  v_comuna text;
  ln jsonb;
  pendientes int;
  recientes int;
  t numeric;
begin
  if p_origen not in ('web', 'vendedor', 'propietario') or ((p_origen = 'vendedor') <> (p_vendedor is not null))
     or p_ingreso is null or p_ingreso not in ('cliente', 'vendedor', 'propietario')
     or (p_ingreso = 'vendedor' and p_origen <> 'vendedor') or (p_ingreso = 'cliente' and p_origen <> 'web') then
    raise exception 'Origen no válido' using errcode = '22023';
  end if;
  select * into cd from configuracion_domicilio where id = 1;
  select * into c from configuracion where id = 1;
  t := 1 + c.tasa_iva;
  begin
    v_key := (p ->> 'idempotencyKey')::uuid;
  exception when others then v_key := null;
  end;
  if v_key is null then raise exception 'Falta la clave del envío' using errcode = '22023'; end if;

  -- Reintento del mismo envío: devuelve el pedido ya creado, solo a quien lo creó.
  select * into existente from pedidos_domicilio where idempotency_key = v_key;
  if found then
    if existente.vendedor_id is distinct from p_vendedor or existente.creado_por is distinct from auth.uid() then raise exception 'Clave de envío ya usada' using errcode = '22023'; end if;
    return jsonb_build_object('ok', true, 'repetido', true, 'numero', existente.numero, 'total', existente.total,
      'fechaProgramada', existente.fecha_programada, 'medioPago', existente.medio_pago);
  end if;

  if not cd.habilitado then raise exception 'Los pedidos a domicilio no están habilitados' using errcode = '22023'; end if;

  select count(*) into recientes from pedidos_domicilio where creado_en > now() - interval '10 minutes';
  if recientes >= 60 then raise exception 'Recibimos demasiados pedidos en este momento. Inténtalo en unos minutos.' using errcode = '22023'; end if;

  v_tel_s := telefono_cl(p ->> 'solicitanteTelefono');
  if v_tel_s is null then raise exception 'Teléfono del solicitante no válido' using errcode = '22023'; end if;
  v_mismo := coalesce((p ->> 'mismoReceptor')::boolean, false);
  v_tel_d := case when v_mismo then v_tel_s else telefono_cl(p ->> 'destinatarioTelefono') end;
  if v_tel_d is null then raise exception 'Teléfono de contacto del destinatario no válido' using errcode = '22023'; end if;

  select count(*) into pendientes from pedidos_domicilio
    where solicitante_telefono = v_tel_s and estado = 'SOLICITADO' and confirmacion = 'pendiente';
  if pendientes >= cd.max_pendientes_por_telefono then
    raise exception 'Ya tienes pedidos pendientes de confirmación. Te contactaremos pronto.' using errcode = '22023';
  end if;

  v_medios := case when cardinality(cd.medios_pago) > 0 then cd.medios_pago else c.medios_pago end;
  v_medio := p ->> 'medioPago';
  if v_medio is null or not (v_medio = any(v_medios)) then raise exception 'Medio de pago no disponible' using errcode = '22023'; end if;

  select comuna into v_comuna from cobertura_comunas where activa and texto_busqueda(comuna) = texto_busqueda(trim(coalesce(p ->> 'comuna', '')));
  cot := cotizar_pedido_domicilio(p -> 'lineas', v_comuna);
  if not (cot ->> 'ok')::boolean then
    raise exception '%', (select string_agg(x, ' ') from jsonb_array_elements_text(cot -> 'errores') x) using errcode = '22023';
  end if;

  begin
    v_fecha := (p ->> 'fechaEntrega')::date;
  exception when others then v_fecha := null;
  end;
  v_motivo := motivo_fecha_no_disponible(v_fecha, (cot ->> 'carga')::numeric);
  if v_motivo is not null then raise exception '%', v_motivo using errcode = '22023'; end if;

  begin
    v_lat := (p ->> 'lat')::numeric;
    v_lng := (p ->> 'lng')::numeric;
  exception when others then v_lat := null; v_lng := null;
  end;
  if v_lat is null or v_lng is null or v_lat not between -34.4 and -32.8 or v_lng not between -71.8 and -69.7 then
    v_lat := null; v_lng := null;
  end if;

  v_numero := 'PD-' || to_char(now() at time zone c.zona_horaria, 'YYYY') || '-' || lpad(nextval('pedido_domicilio_seq')::text, 6, '0');
  insert into pedidos_domicilio (
    numero, idempotency_key, solicitante_nombre, solicitante_telefono, solicitante_correo, mismo_receptor,
    destinatario_nombre, destinatario_telefono, direccion, comuna, referencias, instrucciones,
    lat, lng, geo_estado, geo_fuente, fecha_solicitada, fecha_programada, medio_pago,
    subtotal_neto, envases_neto, despacho_neto, neto, tasa_iva, iva, total,
    precios_con_iva, subtotal_final, envases_final, despacho_final, condiciones, observaciones,
    origen, vendedor_id, creado_por, ingresado_por)
  values (
    v_numero, v_key, trim(p ->> 'solicitanteNombre'), v_tel_s, nullif(lower(trim(p ->> 'solicitanteCorreo')), ''), v_mismo,
    case when v_mismo then trim(p ->> 'solicitanteNombre') else trim(p ->> 'destinatarioNombre') end, v_tel_d,
    trim(p ->> 'direccion'), v_comuna, nullif(trim(p ->> 'referencias'), ''), nullif(trim(p ->> 'instrucciones'), ''),
    v_lat, v_lng, case when v_lat is null then 'pendiente' else 'ubicado' end, case when v_lat is null then null else 'cliente' end,
    v_fecha, v_fecha, v_medio,
    (cot ->> 'subtotalNeto')::bigint, (cot ->> 'envasesNeto')::bigint, (cot ->> 'despachoNeto')::bigint,
    (cot ->> 'neto')::bigint, (cot ->> 'tasaIva')::numeric, (cot ->> 'iva')::bigint, (cot ->> 'total')::bigint,
    true, (cot ->> 'subtotal')::bigint, (cot ->> 'envases')::bigint, (cot ->> 'despacho')::bigint,
    jsonb_build_object('tasaIva', c.tasa_iva, 'preciosConIva', true, 'despachoComuna', cot -> 'despacho',
                       'despacharConPagoPendiente', cd.despachar_con_pago_pendiente, 'unidadesMinimas', cd.unidades_minimas,
                       'horarioReparto', c.horario_reparto),
    nullif(trim(p ->> 'observaciones'), ''),
    p_origen, p_vendedor, auth.uid(), p_ingreso)
  returning id into v_id;

  for ln in select * from jsonb_array_elements(cot -> 'lineas') loop
    insert into lineas_pedido_domicilio (pedido_id, sku, nombre, cantidad,
      precio_unitario_neto, total_neto, precio_unitario_final, total_final,
      retornable, envases_entregados, envases_comprados,
      precio_envase_neto, total_envases_neto, precio_envase_final, total_envases_final, unidades_carga)
    values (v_id, ln ->> 'sku', ln ->> 'nombre', (ln ->> 'cantidad')::int,
      round((ln ->> 'precioUnitario')::bigint / t), round((ln ->> 'total')::bigint / t),
      (ln ->> 'precioUnitario')::bigint, (ln ->> 'total')::bigint,
      (ln ->> 'retornable')::boolean, (ln ->> 'envasesEntregados')::int, (ln ->> 'envasesComprados')::int,
      round((ln ->> 'precioEnvase')::bigint / t), round((ln ->> 'totalEnvases')::bigint / t),
      (ln ->> 'precioEnvase')::bigint, (ln ->> 'totalEnvases')::bigint, (ln ->> 'unidadesCarga')::numeric);
  end loop;

  v_token := encode(gen_random_bytes(24), 'hex');
  insert into pedidos_tokens (pedido_id, token_hash) values (v_id, digest(v_token, 'sha256'));
  insert into eventos_pedido (pedido_id, tipo, detalle, actor, actor_tipo)
    values (v_id, 'creado',
            jsonb_build_object('total', (cot ->> 'total')::bigint, 'fecha', v_fecha, 'medioPago', v_medio, 'origen', p_origen, 'ingresadoPor', p_ingreso)
              || case when p_vendedor is not null then jsonb_build_object('vendedor', (select nombre from vendedores where id = p_vendedor),
                                                                   'atribuidoA', (select nombre from vendedores where id = p_vendedor)) else '{}'::jsonb end,
            auth.uid(), p_ingreso);

  return jsonb_build_object('ok', true, 'repetido', false, 'numero', v_numero, 'token', v_token, 'total', (cot ->> 'total')::bigint,
    'fechaProgramada', v_fecha, 'medioPago', v_medio);
exception
  when unique_violation then
    select * into existente from pedidos_domicilio where idempotency_key = v_key;
    if found and existente.vendedor_id is not distinct from p_vendedor and existente.creado_por is not distinct from auth.uid() then
      return jsonb_build_object('ok', true, 'repetido', true, 'numero', existente.numero, 'total', existente.total,
        'fechaProgramada', existente.fecha_programada, 'medioPago', existente.medio_pago);
    end if;
    raise;
end $$;
revoke execute on function _crear_pedido_domicilio(jsonb, uuid, text, text) from public, anon, authenticated;

-- La versión anterior (3 argumentos) se conserva y delega, con el ingreso que corresponde a cada origen.
create or replace function _crear_pedido_domicilio(p jsonb, p_vendedor uuid, p_origen text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
begin
  return _crear_pedido_domicilio(p, p_vendedor, p_origen,
    case p_origen when 'vendedor' then 'vendedor' when 'propietario' then 'propietario' else 'cliente' end);
end $$;
revoke execute on function _crear_pedido_domicilio(jsonb, uuid, text) from public, anon, authenticated;

-- =====================================================================
-- 3. Nuevo pedido desde el portal del propietario
--    p_vendedor null  -> venta propia de Mauricio (origen propietario, sin comisión).
--    p_vendedor = id  -> venta atribuida a ese vendedor (activo y con cuenta vinculada):
--                        aparece en su tablero y genera la comisión con las reglas vigentes.
--    En ambos casos queda ingresado_por = propietario y creado_por = Mauricio.
-- =====================================================================
create or replace function crear_pedido_propietario(p jsonb, p_vendedor uuid default null) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
begin
  if auth.uid() is null or not es_propietario() then raise exception 'No autorizado' using errcode = '42501'; end if;
  if p_vendedor is not null and not exists (select 1 from vendedores where id = p_vendedor and activo and user_id is not null) then
    raise exception 'El vendedor seleccionado no está activo' using errcode = '22023';
  end if;
  return _crear_pedido_domicilio(p, p_vendedor, case when p_vendedor is null then 'propietario' else 'vendedor' end, 'propietario');
end $$;
revoke execute on function crear_pedido_propietario(jsonb, uuid) from public, anon;
grant execute on function crear_pedido_propietario(jsonb, uuid) to authenticated;
