-- =====================================================================
-- Datos comerciales informados por la empresa el 26-10-2026 y ajustes de modelo:
--
-- 1. Horarios por día (reparto y atención telefónica), con minutos.
--    L-V 08:30-17:30 y sábado 09:00-14:00 (reparto); L-V 09:00-17:00 y sábado
--    09:00-12:00 (atención). `dias_entrega` y las horas enteras de `configuracion`
--    pasan a derivarse del horario (una sola fuente de verdad).
-- 2. Precios a domicilio FINALES (IVA incluido), distintos de los de empresas
--    (neto + IVA). Envase retornable con recambio obligatorio o compra de envase.
-- 3. Feriados nacionales de Chile (resto de 2026 y 2027).
-- 4. Precios de empresas, mínimos, punto de salida, vehículo y datos bancarios.
--
-- Migración INCREMENTAL. No borra datos. En una base con la semilla ya aplicada
-- actualiza los datos; en una instalación nueva la semilla trae los mismos valores.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Horarios semanales {"1":{"inicio":"08:30","fin":"17:30"}, ...} (1 = lunes)
-- ---------------------------------------------------------------------
create or replace function horario_semana_valido(h jsonb) returns boolean
language plpgsql immutable as $$
declare
  k text;
  v jsonb;
begin
  if h is null then return true; end if;
  if jsonb_typeof(h) <> 'object' then return false; end if;
  for k, v in select * from jsonb_each(h) loop
    if k !~ '^[1-7]$' or jsonb_typeof(v) <> 'object' then return false; end if;
    if coalesce(v ->> 'inicio', '') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' or coalesce(v ->> 'fin', '') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then
      return false;
    end if;
    if (v ->> 'fin') <= (v ->> 'inicio') then return false; end if;
  end loop;
  return true;
end $$;

alter table configuracion
  add column horario_reparto  jsonb check (horario_semana_valido(horario_reparto)),
  add column horario_atencion_telefonica jsonb check (horario_semana_valido(horario_atencion_telefonica));

comment on column configuracion.horario_reparto is 'Ventana de entrega por día ISO (1 = lunes). Define los días de reparto.';
comment on column configuracion.horario_atencion_telefonica is 'Horario de atención telefónica por día ISO (para confirmar pedidos). Reemplaza atencion_dias / atencion_hora_* (sin uso).';

-- dias_entrega y las horas enteras (usadas como referencia general) se derivan del horario.
create or replace function sincronizar_horario_reparto() returns trigger
language plpgsql as $$
begin
  if new.horario_reparto is not null then
    if new.horario_reparto = '{}'::jsonb then raise exception 'Configura al menos un día de reparto' using errcode = '22023'; end if;
    new.dias_entrega := (select array_agg(k::int order by k::int) from jsonb_object_keys(new.horario_reparto) k);
    new.hora_inicio_entrega := (select floor(min(extract(epoch from (v ->> 'inicio')::time)) / 3600)::int from jsonb_each(new.horario_reparto) e(k, v));
    new.hora_fin_entrega := (select least(ceil(max(extract(epoch from (v ->> 'fin')::time)) / 3600)::int, 24) from jsonb_each(new.horario_reparto) e(k, v));
  end if;
  return new;
end $$;
create trigger configuracion_horario before insert or update on configuracion
  for each row execute function sincronizar_horario_reparto();

-- Hora de término del reparto para una fecha (horario del día o, si no hay, la referencia general).
create or replace function fin_reparto(f date) returns time
language sql stable security definer set search_path = public as $$
  select coalesce((horario_reparto -> extract(isodow from f)::int::text ->> 'fin')::time,
                  case when hora_fin_entrega >= 24 then time '23:59' else make_time(hora_fin_entrega, 0, 0) end)
  from configuracion where id = 1;
$$;

-- Igual que antes, pero el corte del día usa la hora de término de ESE día (p. ej. sábado 14:00).
create or replace function primera_fecha_entrega(p_ahora timestamptz default now()) returns date
language plpgsql stable security definer set search_path = public as $$
declare
  c configuracion;
  listo timestamp;
  d date;
begin
  select * into c from configuracion where id = 1;
  listo := (p_ahora + make_interval(hours => c.anticipacion_horas)) at time zone c.zona_horaria;
  d := listo::date;
  if es_dia_operativo(d) and listo::time < fin_reparto(d) then return d; end if;
  return siguiente_dia_operativo(d);
end $$;

-- ---------------------------------------------------------------------
-- 2. Precios a domicilio (finales, IVA incluido)
-- ---------------------------------------------------------------------
alter table productos
  add column precio_domicilio        bigint check (precio_domicilio >= 0),
  add column precio_envase_domicilio bigint check (precio_envase_domicilio >= 0);
comment on column productos.precio_domicilio is 'Precio FINAL a domicilio (IVA incluido). Null = sin precio a domicilio.';
comment on column productos.precio_envase_domicilio is 'Precio FINAL del envase nuevo a domicilio (IVA incluido). Null = no se vende envase a domicilio.';
comment on column productos.precio_envase_neto is 'Precio NETO del envase nuevo para empresas.';

alter table pedidos_domicilio
  add column precios_con_iva boolean not null default false,
  add column subtotal_final  bigint,
  add column envases_final   bigint,
  add column despacho_final  bigint,
  add constraint pedidos_dom_finales check (not precios_con_iva or total = subtotal_final + envases_final + despacho_final);

alter table lineas_pedido_domicilio
  add column precio_unitario_final bigint check (precio_unitario_final >= 0),
  add column total_final           bigint,
  add column precio_envase_final   bigint check (precio_envase_final >= 0),
  add column total_envases_final   bigint;

-- Las líneas con precio final guardan el neto como desglose (redondeado); la regla de
-- "cantidad × precio" se exige sobre el precio con el que se vendió.
do $$
declare r record;
begin
  for r in select conname from pg_constraint
           where conrelid = 'lineas_pedido_domicilio'::regclass and contype = 'c'
             and (pg_get_constraintdef(oid) like '%(cantidad * precio_unitario_neto)%'
                  or pg_get_constraintdef(oid) like '%(envases_comprados * COALESCE(precio_envase_neto%')
  loop
    execute format('alter table lineas_pedido_domicilio drop constraint %I', r.conname);
  end loop;
end $$;
alter table lineas_pedido_domicilio
  add constraint lineas_dom_total check (
    (precio_unitario_final is null and total_neto = cantidad * precio_unitario_neto)
    or (precio_unitario_final is not null and total_final = cantidad * precio_unitario_final)),
  add constraint lineas_dom_envases check (
    (precio_unitario_final is null and total_envases_neto = envases_comprados * coalesce(precio_envase_neto, 0))
    or (precio_unitario_final is not null and total_envases_final = envases_comprados * coalesce(precio_envase_final, 0)));

/*
  Cálculo de un pedido a domicilio con precios FINALES. Los precios salen del catálogo
  (precio_domicilio / precio_envase_domicilio); lo que envíe el cliente se ignora.
  Si no se indica cuántos envases vacíos entrega, se asume recambio completo.
  El IVA se informa como desglose: neto = total / (1 + tasa), redondeado al peso.
*/
create or replace function cotizar_pedido_domicilio(p_lineas jsonb, p_comuna text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  c configuracion;
  cd configuracion_domicilio;
  l jsonb;
  p productos;
  v_cant int;
  v_ent int;
  v_comp int;
  v_ids text[] := '{}';
  errores text[] := '{}';
  lineas jsonb := '[]'::jsonb;
  subtotal bigint := 0;
  envases bigint := 0;
  unidades int := 0;
  bidones int := 0;
  carga numeric := 0;
  despacho_neto bigint;
  despacho bigint;
  total bigint;
  sub_neto bigint;
  env_neto bigint;
  neto bigint;
begin
  select * into c from configuracion where id = 1;
  select * into cd from configuracion_domicilio where id = 1;
  if not cd.habilitado then errores := array_append(errores, 'Los pedidos a domicilio no están habilitados.'::text); end if;
  if jsonb_typeof(p_lineas) is distinct from 'array' or jsonb_array_length(p_lineas) = 0 then
    return jsonb_build_object('ok', false, 'errores', jsonb_build_array('Agrega al menos un producto.'));
  end if;
  if jsonb_array_length(p_lineas) > 20 then
    return jsonb_build_object('ok', false, 'errores', jsonb_build_array('Demasiados productos en un pedido.'));
  end if;

  for l in select * from jsonb_array_elements(p_lineas) loop
    if jsonb_typeof(l) is distinct from 'object' or jsonb_typeof(l -> 'cantidad') is distinct from 'number'
       or jsonb_typeof(l -> 'productoId') is distinct from 'string' then
      errores := array_append(errores, 'Producto o cantidad no válidos.'::text); continue;
    end if;
    if (l ->> 'cantidad')::numeric not between 1 and 1000 or (l ->> 'cantidad')::numeric <> floor((l ->> 'cantidad')::numeric) then
      errores := array_append(errores, 'Las cantidades deben ser números enteros entre 1 y 1000.'::text); continue;
    end if;
    if (l ->> 'productoId') = any(v_ids) then errores := array_append(errores, 'Cada producto puede aparecer una sola vez.'::text); continue; end if;
    v_ids := array_append(v_ids, l ->> 'productoId');
    v_cant := (l ->> 'cantidad')::numeric::int;
    select * into p from productos where lower(sku) = lower(l ->> 'productoId') and activo and venta_domicilio;
    if not found then errores := array_append(errores, format('Producto no disponible: %s.', l ->> 'productoId')); continue; end if;
    if p.precio_domicilio is null then
      errores := array_append(errores, format('%s aún no tiene precio a domicilio.', p.nombre)); continue;
    end if;
    v_ent := 0; v_comp := 0;
    if p.retornable then
      if jsonb_typeof(l -> 'envasesEntregados') is not null and jsonb_typeof(l -> 'envasesEntregados') not in ('number', 'null') then
        errores := array_append(errores, format('Envases a entregar no válidos para %s.', p.nombre)); continue;
      end if;
      v_ent := case when jsonb_typeof(l -> 'envasesEntregados') = 'number'
                    then least(greatest(floor((l ->> 'envasesEntregados')::numeric), -1), 100000)::int else v_cant end;
      if v_ent < 0 or v_ent > v_cant then errores := array_append(errores, format('Envases a entregar no válidos para %s.', p.nombre)); continue; end if;
      v_comp := v_cant - v_ent;
      if v_comp > 0 and p.precio_envase_domicilio is null then
        errores := array_append(errores, format('Para %s debes entregar un envase vacío por cada bidón.', p.nombre));
        continue;
      end if;
    end if;
    subtotal := subtotal + v_cant * p.precio_domicilio;
    envases := envases + v_comp * coalesce(p.precio_envase_domicilio, 0);
    unidades := unidades + v_cant;
    if p.categoria = 'bidon' then bidones := bidones + v_cant; end if;
    carga := carga + v_cant * p.unidades_carga;
    lineas := lineas || jsonb_build_object(
      'productoId', lower(p.sku), 'sku', p.sku, 'nombre', p.nombre, 'cantidad', v_cant,
      'precioUnitario', p.precio_domicilio, 'total', v_cant * p.precio_domicilio,
      'retornable', p.retornable, 'envasesEntregados', v_ent, 'envasesComprados', v_comp,
      'precioEnvase', case when p.retornable then p.precio_envase_domicilio end,
      'totalEnvases', v_comp * coalesce(p.precio_envase_domicilio, 0),
      'unidadesCarga', p.unidades_carga);
  end loop;

  select costo_despacho_neto into despacho_neto from cobertura_comunas
    where activa and texto_busqueda(comuna) = texto_busqueda(trim(coalesce(p_comuna, '')));
  if despacho_neto is null then errores := array_append(errores, format('No tenemos despacho configurado para la comuna "%s".', coalesce(p_comuna, ''))); end if;
  if unidades > cd.max_unidades_por_pedido then
    errores := array_append(errores, format('Para más de %s unidades, contáctanos directamente.', cd.max_unidades_por_pedido));
  end if;
  -- El mínimo se cuenta en bidones de cualquier formato (los dispensadores no suman ni lo exigen solos).
  if bidones > 0 and bidones < cd.unidades_minimas then
    errores := array_append(errores, format('El pedido mínimo a domicilio es de %s bidones (de cualquier formato).', cd.unidades_minimas));
  end if;

  if array_length(errores, 1) > 0 then
    return jsonb_build_object('ok', false, 'errores', to_jsonb(errores));
  end if;
  despacho := despacho_neto + round(despacho_neto * c.tasa_iva);
  total := subtotal + envases + despacho;
  sub_neto := round(subtotal / (1 + c.tasa_iva));
  env_neto := round(envases / (1 + c.tasa_iva));
  neto := sub_neto + env_neto + despacho_neto;
  if sub_neto < cd.monto_minimo_neto then
    return jsonb_build_object('ok', false, 'errores', jsonb_build_array('El pedido no alcanza el monto mínimo.'));
  end if;
  return jsonb_build_object(
    'ok', true, 'preciosConIva', true, 'lineas', lineas,
    'subtotal', subtotal, 'envases', envases, 'despacho', despacho, 'total', total,
    'subtotalNeto', sub_neto, 'envasesNeto', env_neto, 'despachoNeto', despacho_neto,
    'neto', neto, 'tasaIva', c.tasa_iva, 'iva', total - neto, 'unidades', unidades, 'carga', carga);
end $$;

-- Mismo flujo que la versión anterior (validaciones, anti-duplicados, límites); guarda precios finales.
create or replace function crear_pedido_domicilio(p jsonb) returns jsonb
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
  select * into cd from configuracion_domicilio where id = 1;
  select * into c from configuracion where id = 1;
  t := 1 + c.tasa_iva;
  begin
    v_key := (p ->> 'idempotencyKey')::uuid;
  exception when others then v_key := null;
  end;
  if v_key is null then raise exception 'Falta la clave del envío' using errcode = '22023'; end if;

  select * into existente from pedidos_domicilio where idempotency_key = v_key;
  if found then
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
    precios_con_iva, subtotal_final, envases_final, despacho_final, condiciones, observaciones)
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
    nullif(trim(p ->> 'observaciones'), ''))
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
    values (v_id, 'creado', jsonb_build_object('total', (cot ->> 'total')::bigint, 'fecha', v_fecha, 'medioPago', v_medio), auth.uid(), 'cliente');

  return jsonb_build_object('ok', true, 'repetido', false, 'numero', v_numero, 'token', v_token, 'total', (cot ->> 'total')::bigint,
    'fechaProgramada', v_fecha, 'medioPago', v_medio);
exception
  when unique_violation then
    select * into existente from pedidos_domicilio where idempotency_key = v_key;
    if found then
      return jsonb_build_object('ok', true, 'repetido', true, 'numero', existente.numero, 'total', existente.total,
        'fechaProgramada', existente.fecha_programada, 'medioPago', existente.medio_pago);
    end if;
    raise;
end $$;

revoke execute on function fin_reparto(date), sincronizar_horario_reparto() from public, anon, authenticated;
grant execute on function cotizar_pedido_domicilio(jsonb, text), crear_pedido_domicilio(jsonb), primera_fecha_entrega(timestamptz) to anon, authenticated;

-- ---------------------------------------------------------------------
-- 3. Feriados nacionales de Chile (fuentes: feriados.cl y prensa nacional, 26-10-2026).
--    Se omiten los regionales (Arica, Chillán). Los años siguientes se agregan en
--    Portal › Operación › Feriados.
-- ---------------------------------------------------------------------
insert into fechas_sin_entrega (fecha, motivo) values
  ('2026-10-31', 'Feriado: Día de las Iglesias Evangélicas y Protestantes'),
  ('2026-11-01', 'Feriado: Día de Todos los Santos'),
  ('2026-12-08', 'Feriado: Inmaculada Concepción'),
  ('2026-12-25', 'Feriado: Navidad'),
  ('2027-01-01', 'Feriado: Año Nuevo'),
  ('2027-03-26', 'Feriado: Viernes Santo'),
  ('2027-03-27', 'Feriado: Sábado Santo'),
  ('2027-05-01', 'Feriado: Día Nacional del Trabajo'),
  ('2027-05-21', 'Feriado: Día de las Glorias Navales'),
  ('2027-06-21', 'Feriado: Día Nacional de los Pueblos Indígenas'),
  ('2027-06-28', 'Feriado: San Pedro y San Pablo'),
  ('2027-07-16', 'Feriado: Día de la Virgen del Carmen'),
  ('2027-08-15', 'Feriado: Asunción de la Virgen'),
  ('2027-09-17', 'Feriado: Fiestas Patrias (adicional)'),
  ('2027-09-18', 'Feriado: Independencia Nacional'),
  ('2027-09-19', 'Feriado: Día de las Glorias del Ejército'),
  ('2027-10-11', 'Feriado: Encuentro de Dos Mundos'),
  ('2027-10-31', 'Feriado: Día de las Iglesias Evangélicas y Protestantes'),
  ('2027-11-01', 'Feriado: Día de Todos los Santos'),
  ('2027-12-08', 'Feriado: Inmaculada Concepción'),
  ('2027-12-25', 'Feriado: Navidad')
on conflict (fecha) do nothing;

-- ---------------------------------------------------------------------
-- 4. Datos comerciales (solo si la semilla ya se aplicó; si no, los trae la semilla)
-- ---------------------------------------------------------------------
update configuracion set
  horario_reparto = '{"1":{"inicio":"08:30","fin":"17:30"},"2":{"inicio":"08:30","fin":"17:30"},"3":{"inicio":"08:30","fin":"17:30"},"4":{"inicio":"08:30","fin":"17:30"},"5":{"inicio":"08:30","fin":"17:30"},"6":{"inicio":"09:00","fin":"14:00"}}',
  horario_atencion_telefonica = '{"1":{"inicio":"09:00","fin":"17:00"},"2":{"inicio":"09:00","fin":"17:00"},"3":{"inicio":"09:00","fin":"17:00"},"4":{"inicio":"09:00","fin":"17:00"},"5":{"inicio":"09:00","fin":"17:00"},"6":{"inicio":"09:00","fin":"12:00"}}',
  calendario_confirmado = true,
  pedido_minimo_unidades = 10,
  horario_atencion = 'Entregas de lunes a viernes de 08:30 a 17:30 y sábados de 09:00 a 14:00. Atención telefónica de lunes a viernes de 09:00 a 17:00 y sábados de 09:00 a 12:00.'
where id = 1;

-- Empresas: precios netos (+ IVA). Domicilio: precios finales (IVA incluido). Envase retornable.
update productos set precio_neto = 2500, es_precio_demo = false, retornable = true, precio_envase_neto = 2500,
  precio_domicilio = 2500, precio_envase_domicilio = 2600, venta_domicilio = true
where sku = 'BID-20';
update productos set precio_neto = 1600, es_precio_demo = false, retornable = true, precio_envase_neto = 2100,
  precio_domicilio = 1600, precio_envase_domicilio = 2100, venta_domicilio = true
where sku = 'BID-10';

update configuracion_domicilio set
  unidades_minimas = 4,
  despachar_con_pago_pendiente = true,
  deposito_direccion = 'Manantiales 6059, Quinta Normal',
  regresar_al_deposito = true
where id = 1;

update configuracion_cotizacion set
  banco = 'BancoEstado', tipo_cuenta = 'Cuenta corriente', numero_cuenta = '5070112215',
  titular_cuenta = 'Agua Purificada Ríos de Manantiales SpA', rut_titular = '77169576-0',
  correo_pagos = 'mrios@riosdemanantiales.cl'
where id = 1;

-- Un vehículo de reparto con capacidad para 120 bidones de 20 L (sin repartidor aún).
insert into vehiculos (nombre, capacidad_unidades)
select 'Vehículo de reparto 1', 120 where not exists (select 1 from vehiculos);

insert into auditoria (actor, accion, entidad, entidad_id, detalle)
values ('sistema', 'datos_comerciales_2026_10_26', 'configuracion', '1',
        jsonb_build_object('fuente', 'Informado por la empresa el 26-10-2026'));
