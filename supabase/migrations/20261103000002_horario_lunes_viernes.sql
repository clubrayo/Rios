-- =====================================================================
-- Horario de atención y reparto: lunes a viernes de 08:30 a 17:30
-- (America/Santiago). Sin atención ni reparto sábados, domingos ni feriados.
--
-- * Se quita el sábado del horario de reparto y del de atención telefónica.
-- * La planificación (n8n a las 00:30 o manual) no crea rutas en un día no
--   operativo: registra la ejecución como "omitida" con el motivo.
-- * Pedidos existentes con una fecha que ya no es operativa: NO se cambian; se
--   listan para que Mauricio los revise (pedidos_fecha_no_operativa()).
--
-- Migración INCREMENTAL. Reutiliza el calendario y los feriados existentes.
-- =====================================================================

update configuracion set
  horario_reparto = '{"1":{"inicio":"08:30","fin":"17:30"},"2":{"inicio":"08:30","fin":"17:30"},"3":{"inicio":"08:30","fin":"17:30"},"4":{"inicio":"08:30","fin":"17:30"},"5":{"inicio":"08:30","fin":"17:30"}}',
  horario_atencion_telefonica = '{"1":{"inicio":"08:30","fin":"17:30"},"2":{"inicio":"08:30","fin":"17:30"},"3":{"inicio":"08:30","fin":"17:30"},"4":{"inicio":"08:30","fin":"17:30"},"5":{"inicio":"08:30","fin":"17:30"}}',
  zona_horaria = 'America/Santiago',
  horario_atencion = 'Atención y reparto de lunes a viernes de 08:30 a 17:30. Sin atención ni reparto sábados, domingos y feriados.'
where id = 1;

insert into auditoria (actor, accion, entidad, entidad_id, detalle)
values ('sistema', 'horario_lunes_a_viernes_2026_11_03', 'configuracion', '1',
        jsonb_build_object('reparto', 'L-V 08:30-17:30', 'atencion', 'L-V 08:30-17:30', 'sabado', 'eliminado'));

-- Motivo por el que una fecha no es operativa (null si lo es).
create or replace function motivo_dia_no_operativo(f date) returns text
language sql stable security definer set search_path = public as $$
  select case
    when f is null then 'Sin fecha'
    when es_dia_operativo(f) then null
    when exists (select 1 from fechas_sin_entrega where fecha = f)
      then coalesce((select motivo from fechas_sin_entrega where fecha = f), 'Feriado')
    else 'No hay atención ni reparto los ' ||
      (array['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábados', 'domingos'])[extract(isodow from f)::int]
  end;
$$;

-- Planificación: igual que antes, pero en un día no operativo termina sin crear rutas.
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
revoke execute on function _planificar_reparto(date, text) from public, anon, authenticated;

-- Pedidos vigentes cuya fecha programada no es operativa (p. ej. sábados agendados
-- antes de este cambio). Solo para revisión: no se modifican automáticamente.
create or replace function pedidos_fecha_no_operativa()
returns table (id uuid, numero text, fecha_programada date, motivo text, confirmacion text, solicitante_nombre text, comuna text, origen text)
language sql stable security definer set search_path = public as $$
  select p.id, p.numero, p.fecha_programada, motivo_dia_no_operativo(p.fecha_programada), p.confirmacion,
         p.solicitante_nombre, p.comuna, p.origen
  from pedidos_domicilio p
  where tiene_permiso('confirmar_pedidos') and p.estado = 'SOLICITADO' and not es_dia_operativo(p.fecha_programada)
  order by p.fecha_programada, p.numero;
$$;

revoke execute on function pedidos_fecha_no_operativa() from public, anon;
grant execute on function pedidos_fecha_no_operativa(), motivo_dia_no_operativo(date) to authenticated;
grant execute on function motivo_dia_no_operativo(date) to anon;
