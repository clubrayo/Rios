-- Cambio de fecha desde el portal: permite pasar un pedido a HOY (p. ej. el repartidor ya está en ruta).
-- Incremental: no modifica migraciones aplicadas. La anticipación de los pedidos públicos (24 h) no cambia.

alter table configuracion
  add column anticipacion_cambio_horas int not null default 0 check (anticipacion_cambio_horas between 0 and 168);
comment on column configuracion.anticipacion_cambio_horas is
  'Horas de margen para cambiar un pedido a HOY desde el portal: debe alcanzar antes del término del reparto de hoy. No afecta pedidos públicos.';

/*
  Motivo por el que una fecha NO sirve para un cambio manual del propietario; null si sirve.
  Igual que motivo_fecha_no_disponible, pero acepta la fecha de hoy si todavía alcanza a entregarse
  (anticipacion_cambio_horas antes del término del reparto de ese día). p_ahora permite probarlo con fechas fijas.
*/
create or replace function motivo_cambio_fecha(f date, p_carga numeric, p_excluir uuid default null, p_ahora timestamptz default now())
returns text
language plpgsql stable security definer set search_path = public as $$
declare
  c configuracion;
  cd configuracion_domicilio;
  ahora timestamp := p_ahora at time zone zona_negocio();
  hoy date := ahora::date;
  fin time;
begin
  select * into c from configuracion where id = 1;
  select * into cd from configuracion_domicilio where id = 1;
  if f is null then return 'Indica una fecha de entrega.'; end if;
  if f < hoy then return 'La nueva fecha debe ser hoy o posterior.'; end if;
  if not es_dia_operativo(f) then return 'No hay reparto ese día.'; end if;
  if f = hoy then
    fin := fin_reparto(f);
    if ahora + make_interval(hours => c.anticipacion_cambio_horas) >= hoy + fin then
      return format('Ya no alcanza para entregar hoy: el reparto de hoy termina a las %s.', to_char(fin, 'HH24:MI'));
    end if;
  end if;
  if f > hoy + cd.dias_reserva_max then return 'La fecha está demasiado lejos.'; end if;
  if cd.capacidad_diaria_unidades is not null and carga_programada(f, p_excluir) + p_carga > cd.capacidad_diaria_unidades then
    return 'No queda capacidad de reparto para ese día.';
  end if;
  return null;
end $$;
revoke execute on function motivo_cambio_fecha(date, numeric, uuid, timestamptz) from public, anon, authenticated;

-- CAMBIO_DE_FECHA solicitado al propietario (fuera de la ruta). Ahora acepta hoy según anticipacion_cambio_horas.
create or replace function reprogramar_pedido(p_id uuid, p_fecha date, p_motivo text) returns void
language plpgsql security definer set search_path = public as $$
declare
  p pedidos_domicilio;
  v_motivo text;
begin
  perform exigir('confirmar_pedidos');
  if length(trim(coalesce(p_motivo, ''))) < 3 then raise exception 'Indica el motivo del cambio de fecha' using errcode = '22023'; end if;
  select * into p from pedidos_domicilio where id = p_id for update;
  if not found then raise exception 'Pedido no encontrado' using errcode = 'P0002'; end if;
  if p.estado <> 'SOLICITADO' then raise exception 'Solo se reprograma un pedido solicitado' using errcode = '22023'; end if;
  if p_fecha = p.fecha_programada then raise exception 'La nueva fecha es igual a la actual' using errcode = '22023'; end if;
  v_motivo := motivo_cambio_fecha(p_fecha, carga_pedido(p_id), p_id);
  if v_motivo is not null then raise exception '%', v_motivo using errcode = '22023'; end if;
  perform _retirar_parada_pendiente(p_id, 'Cambio de fecha');
  update pedidos_domicilio set estado = 'SOLICITADO', fecha_programada = p_fecha where id = p_id;
  perform registrar_evento_pedido(p_id, 'CAMBIO_DE_FECHA', jsonb_build_object('de', p.fecha_programada, 'a', p_fecha, 'motivo', left(trim(p_motivo), 500)));
end $$;
