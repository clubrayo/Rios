-- Pedidos de empresa desde cotizaciones aceptadas.
-- Al aceptar una cotización se crea un pedido en pedidos_domicilio (origen 'empresa'), así entra al
-- mismo reparto: planificación de las 00:30, rutas, manifiestos, cambio de fecha y cierre.
-- Si la cotización no indicó fecha, o falta algún dato (dirección, teléfono, comuna con reparto,
-- fecha válida), NO se crea: queda "por programar" en el portal hasta que Mauricio la complete.
-- Incremental: no modifica migraciones aplicadas. No genera comisión (no hay vendedor).

-- ---------------------------------------------------------------------
-- 1. Columnas y restricciones
-- ---------------------------------------------------------------------
do $$
declare r record;
begin
  for r in select conname from pg_constraint
           where conrelid = 'pedidos_domicilio'::regclass and contype = 'c'
             and (pg_get_constraintdef(oid) like '%origen%ANY%' or pg_get_constraintdef(oid) like '%metodo_confirmacion%ANY%')
  loop
    execute format('alter table pedidos_domicilio drop constraint %I', r.conname);
  end loop;
  for r in select conname from pg_constraint
           where conrelid = 'eventos_cotizacion'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%tipo%ANY%'
  loop
    execute format('alter table eventos_cotizacion drop constraint %I', r.conname);
  end loop;
end $$;

alter table pedidos_domicilio
  add column cotizacion_id uuid references cotizaciones(id),
  add constraint pedidos_dom_origen check (origen in ('web', 'vendedor', 'propietario', 'empresa')),
  add constraint pedidos_dom_metodo_confirmacion check (metodo_confirmacion in ('comprobante', 'telefono', 'cotizacion')),
  add constraint pedidos_dom_empresa check ((origen = 'empresa') = (cotizacion_id is not null));
-- Una cotización genera a lo más un pedido (aceptar dos veces o reintentar no duplica).
create unique index pedidos_dom_cotizacion_unica on pedidos_domicilio (cotizacion_id) where cotizacion_id is not null;
comment on column pedidos_domicilio.cotizacion_id is 'Cotización de empresa aceptada que originó el pedido (origen = empresa).';

alter table eventos_cotizacion
  add constraint eventos_cotizacion_tipo check (tipo in (
    'creada', 'editada', 'emitida', 'estado_cambiado', 'revision_creada',
    'pdf_previsualizado', 'pdf_descargado', 'pdf_compartido', 'whatsapp_abierto',
    'correo_enviado', 'correo_fallido', 'envio_confirmado',
    'pedido_creado', 'pedido_pendiente'));

-- El origen y la cotización no se cambian después de crear el pedido.
create or replace function proteger_cotizacion_pedido() returns trigger
language plpgsql as $$
begin
  if new.cotizacion_id is distinct from old.cotizacion_id then
    raise exception 'La cotización de origen de un pedido no se puede cambiar' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger pedidos_dom_cotizacion before update on pedidos_domicilio
  for each row execute function proteger_cotizacion_pedido();

-- ---------------------------------------------------------------------
-- 2. Datos del pedido a partir de la cotización
-- ---------------------------------------------------------------------
create or replace function _comuna_reparto(p text) returns text
language sql stable security definer set search_path = public as $$
  select comuna from cobertura_comunas where activa and texto_busqueda(comuna) = texto_busqueda(trim(coalesce(p, ''))) limit 1;
$$;

create or replace function _carga_cotizacion(s jsonb) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(sum((l ->> 'cantidad')::int * coalesce((select unidades_carga from productos where sku = l ->> 'sku'), 1)), 0)
  from jsonb_array_elements(coalesce(s -> 'lineas', '[]'::jsonb)) l;
$$;

/*
  null si con estos datos se puede crear el pedido de la cotización; si no, el motivo.
  p_telefono y p_direccion permiten a Mauricio completar lo que la cotización no traía.
*/
create or replace function motivo_pedido_empresa(p_cotizacion uuid, p_fecha date, p_telefono text default null, p_direccion text default null)
returns text
language plpgsql stable security definer set search_path = public as $$
declare
  c cotizaciones;
  s jsonb;
  v_dir text;
begin
  select * into c from cotizaciones where id = p_cotizacion;
  if not found then return 'Cotización no encontrada.'; end if;
  if c.estado <> 'aceptada' then return 'Solo una cotización aceptada genera un pedido.'; end if;
  if exists (select 1 from pedidos_domicilio where cotizacion_id = c.id) then return 'Esta cotización ya tiene un pedido.'; end if;
  s := c.snapshot;
  if jsonb_array_length(coalesce(s -> 'lineas', '[]'::jsonb)) = 0 then return 'La cotización no tiene productos.'; end if;
  if _comuna_reparto(s #>> '{entrega,comuna}') is null then
    return format('La comuna %s no tiene reparto activo.', coalesce(s #>> '{entrega,comuna}', '(sin comuna)'));
  end if;
  v_dir := coalesce(nullif(trim(p_direccion), ''), nullif(trim(s #>> '{entrega,direccion}'), ''), nullif(trim(s #>> '{destinatario,direccion}'), ''));
  if v_dir is null or length(v_dir) < 5 then return 'Falta la dirección de entrega.'; end if;
  if length(v_dir) > 200 then return 'La dirección es demasiado larga.'; end if;
  if telefono_cl(coalesce(nullif(trim(p_telefono), ''), s #>> '{destinatario,telefono}')) is null then
    return 'Falta un teléfono de contacto válido.';
  end if;
  if p_fecha is null then return 'Indica la fecha de entrega.'; end if;
  return motivo_cambio_fecha(p_fecha, _carga_cotizacion(s), null);
end $$;

-- Crea el pedido. Supone que motivo_pedido_empresa ya devolvió null (lo vuelve a comprobar).
create or replace function _crear_pedido_empresa(p_cotizacion uuid, p_fecha date, p_telefono text default null, p_direccion text default null)
returns pedidos_domicilio
language plpgsql volatile security definer set search_path = public as $$
declare
  c cotizaciones;
  cfg configuracion;
  s jsonb;
  ln jsonb;
  v_motivo text;
  v_tel text;
  v_dir text;
  v_nombre text;
  v_contacto text;
  v_correo text;
  p pedidos_domicilio;
begin
  perform pg_advisory_xact_lock(hashtext('pedido_empresa:' || p_cotizacion::text));
  v_motivo := motivo_pedido_empresa(p_cotizacion, p_fecha, p_telefono, p_direccion);
  if v_motivo is not null then raise exception '%', v_motivo using errcode = '22023'; end if;
  select * into c from cotizaciones where id = p_cotizacion;
  select * into cfg from configuracion where id = 1;
  s := c.snapshot;
  v_tel := telefono_cl(coalesce(nullif(trim(p_telefono), ''), s #>> '{destinatario,telefono}'));
  v_dir := coalesce(nullif(trim(p_direccion), ''), nullif(trim(s #>> '{entrega,direccion}'), ''), nullif(trim(s #>> '{destinatario,direccion}'), ''));
  v_nombre := left(coalesce(nullif(trim(s #>> '{destinatario,razonSocial}'), ''), nullif(trim(s #>> '{destinatario,nombreContacto}'), ''), 'Empresa ' || c.folio), 120);
  v_contacto := left(coalesce(nullif(trim(s #>> '{destinatario,nombreContacto}'), ''), v_nombre), 120);
  v_correo := lower(trim(s #>> '{destinatario,correo}'));
  if v_correo is null or v_correo !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_correo) > 254 then v_correo := null; end if;

  insert into pedidos_domicilio (
    numero, idempotency_key, solicitante_nombre, solicitante_telefono, solicitante_correo, mismo_receptor,
    destinatario_nombre, destinatario_telefono, direccion, comuna,
    fecha_solicitada, fecha_programada,
    confirmacion, metodo_confirmacion, confirmado_por, confirmado_en, nota_confirmacion,
    medio_pago, subtotal_neto, envases_neto, despacho_neto, neto, tasa_iva, iva, total,
    precios_con_iva, condiciones, observaciones, origen, cotizacion_id, creado_por)
  values (
    'PD-' || to_char(now() at time zone cfg.zona_horaria, 'YYYY') || '-' || lpad(nextval('pedido_domicilio_seq')::text, 6, '0'),
    gen_random_uuid(), v_nombre, v_tel, v_correo, v_contacto = v_nombre,
    v_contacto, v_tel, v_dir, _comuna_reparto(s #>> '{entrega,comuna}'),
    p_fecha, p_fecha,
    'confirmado', 'cotizacion', auth.uid(), now(),
    left(format('Cotización %s%s aceptada', c.folio, case when c.revision > 1 then ' rev. ' || c.revision else '' end), 500),
    'transferencia',
    c.subtotal_neto - c.descuento_neto, 0, c.despacho_neto, c.neto_afecto, c.tasa_iva, c.iva, c.total,
    false,
    jsonb_build_object('cotizacion', c.folio, 'revision', c.revision, 'tasaIva', c.tasa_iva,
                       'descuentoNeto', c.descuento_neto, 'condicionPago', s #>> '{condiciones,condicionPago}',
                       'ventana', s #>> '{entrega,ventana}', 'frecuencia', s #>> '{entrega,frecuencia}',
                       'fechaIndicadaEnCotizacion', (s #>> '{entrega,fechaIndicada}')::boolean,
                       'horarioReparto', cfg.horario_reparto),
    left(nullif(trim(s #>> '{condiciones,observaciones}'), ''), 500),
    'empresa', c.id, auth.uid())
  returning * into p;

  -- Precios netos de la cotización. Los descuentos por línea quedan en el total del pedido (y en condiciones).
  for ln in select * from jsonb_array_elements(s -> 'lineas') loop
    insert into lineas_pedido_domicilio (pedido_id, sku, nombre, cantidad, precio_unitario_neto, total_neto, unidades_carga)
    values (p.id, ln ->> 'sku', left(ln ->> 'nombre', 200), (ln ->> 'cantidad')::int, (ln ->> 'precioUnitarioNeto')::bigint,
            (ln ->> 'cantidad')::int * (ln ->> 'precioUnitarioNeto')::bigint,
            coalesce((select unidades_carga from productos where sku = ln ->> 'sku'), 1));
  end loop;

  perform registrar_evento_pedido(p.id, 'creado', jsonb_build_object('total', p.total, 'fecha', p_fecha, 'medioPago', p.medio_pago,
    'origen', 'empresa', 'cotizacion', c.folio, 'revision', c.revision));
  insert into eventos_cotizacion (cotizacion_id, tipo, detalle)
    values (c.id, 'pedido_creado', jsonb_build_object('pedido', p.numero, 'pedidoId', p.id, 'fecha', p_fecha));
  return p;
end $$;

-- ---------------------------------------------------------------------
-- 3. Al aceptar: crear el pedido si la cotización trae fecha y datos válidos
-- ---------------------------------------------------------------------
create or replace function cotizacion_aceptada_pedido() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_fecha date;
  v_motivo text;
begin
  if new.estado <> 'aceptada' or old.estado = 'aceptada' then return null; end if;
  if coalesce((new.snapshot #>> '{entrega,fechaIndicada}')::boolean, false) then
    begin
      v_fecha := (new.snapshot #>> '{entrega,fechaEntrega}')::date;
    exception when others then v_fecha := null;
    end;
    v_motivo := motivo_pedido_empresa(new.id, v_fecha);
  else
    v_motivo := 'La cotización no indicó fecha de entrega.';
  end if;
  if v_motivo is null then
    -- Un error inesperado no debe impedir registrar la aceptación: queda por programar con el motivo.
    begin
      perform _crear_pedido_empresa(new.id, v_fecha);
    exception when others then
      insert into eventos_cotizacion (cotizacion_id, tipo, detalle)
        values (new.id, 'pedido_pendiente', jsonb_build_object('motivo', left('No se pudo crear el pedido: ' || sqlerrm, 300)));
    end;
  else
    insert into eventos_cotizacion (cotizacion_id, tipo, detalle)
      values (new.id, 'pedido_pendiente', jsonb_build_object('motivo', v_motivo));
  end if;
  return null;
end $$;
create trigger cotizaciones_pedido after update of estado on cotizaciones
  for each row execute function cotizacion_aceptada_pedido();

-- ---------------------------------------------------------------------
-- 4. Portal: programar las pendientes y listarlas
-- ---------------------------------------------------------------------
create or replace function programar_pedido_empresa(p_cotizacion uuid, p_fecha date, p_telefono text default null, p_direccion text default null)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare p pedidos_domicilio;
begin
  if not es_propietario() then raise exception 'No autorizado' using errcode = '42501'; end if;
  p := _crear_pedido_empresa(p_cotizacion, p_fecha, p_telefono, p_direccion);
  return jsonb_build_object('ok', true, 'id', p.id, 'numero', p.numero, 'fechaProgramada', p.fecha_programada);
end $$;

-- Cotizaciones aceptadas que todavía no tienen pedido, con el motivo (último registrado o actual).
create or replace function cotizaciones_por_programar()
returns table (id uuid, folio text, revision int, cliente text, comuna text, direccion text, telefono text,
               fecha_cotizada date, fecha_indicada boolean, total bigint, aceptada_en timestamptz, motivo text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not es_propietario() then raise exception 'No autorizado' using errcode = '42501'; end if;
  return query
    select c.id, c.folio, c.revision,
           coalesce(c.snapshot #>> '{destinatario,razonSocial}', c.snapshot #>> '{destinatario,nombreContacto}'),
           c.snapshot #>> '{entrega,comuna}',
           coalesce(c.snapshot #>> '{entrega,direccion}', c.snapshot #>> '{destinatario,direccion}'),
           c.snapshot #>> '{destinatario,telefono}',
           (c.snapshot #>> '{entrega,fechaEntrega}')::date,
           coalesce((c.snapshot #>> '{entrega,fechaIndicada}')::boolean, false),
           c.total, c.respondida_en,
           case when coalesce((c.snapshot #>> '{entrega,fechaIndicada}')::boolean, false)
                then coalesce(motivo_pedido_empresa(c.id, (c.snapshot #>> '{entrega,fechaEntrega}')::date), 'Lista para programar.')
                else coalesce(motivo_pedido_empresa(c.id, null), 'Sin fecha') end
    from cotizaciones c
    where c.estado = 'aceptada' and not exists (select 1 from pedidos_domicilio p where p.cotizacion_id = c.id)
    order by c.respondida_en nulls last, c.folio;
end $$;

revoke execute on function _comuna_reparto(text), _carga_cotizacion(jsonb), motivo_pedido_empresa(uuid, date, text, text),
  _crear_pedido_empresa(uuid, date, text, text), cotizacion_aceptada_pedido(), proteger_cotizacion_pedido()
  from public, anon, authenticated;
revoke execute on function programar_pedido_empresa(uuid, date, text, text), cotizaciones_por_programar() from public, anon;
grant execute on function programar_pedido_empresa(uuid, date, text, text), cotizaciones_por_programar() to authenticated;
