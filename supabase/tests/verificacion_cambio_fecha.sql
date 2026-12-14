-- Cambio de fecha desde el portal: entrega el mismo día según anticipacion_cambio_horas.
-- Fechas fijas (no dependen de la hora real): viernes 8-ene-2027 con reparto 08:30–17:30 (horario de la semilla).
\set ON_ERROR_STOP on

select pg_temp.esperar((select anticipacion_cambio_horas = 0 from configuracion where id = 1), 'la anticipación para cambios de fecha parte en 0 horas');

-- Mismo día (viernes) con margen 0
select pg_temp.esperar(motivo_cambio_fecha('2027-01-08', 0, null, timestamptz '2027-01-08 10:00:00-03') is null,
  'cambio a hoy permitido a las 10:00 con margen 0');
select pg_temp.esperar(motivo_cambio_fecha('2027-01-08', 0, null, timestamptz '2027-01-08 17:20:00-03') is null,
  'cambio a hoy permitido a las 17:20 (antes de las 17:30)');
select pg_temp.esperar(motivo_cambio_fecha('2027-01-08', 0, null, timestamptz '2027-01-08 17:40:00-03') like 'Ya no alcanza%17:30%',
  'cambio a hoy rechazado a las 17:40, con la hora de término en el mensaje');

-- Con margen de horas: el margen se descuenta del término del reparto
update configuracion set anticipacion_cambio_horas = 1 where id = 1;
select pg_temp.esperar(motivo_cambio_fecha('2027-01-08', 0, null, timestamptz '2027-01-08 17:20:00-03') like 'Ya no alcanza%',
  'con 1 h de margen, a las 17:20 ya no alcanza para hoy');
update configuracion set anticipacion_cambio_horas = 7 where id = 1;
select pg_temp.esperar(motivo_cambio_fecha('2027-01-08', 0, null, timestamptz '2027-01-08 10:00:00-03') is null,
  'con 7 h de margen, a las 10:00 todavía alcanza para hoy (17:00 < 17:30)');
update configuracion set anticipacion_cambio_horas = 8 where id = 1;
select pg_temp.esperar(motivo_cambio_fecha('2027-01-08', 0, null, timestamptz '2027-01-08 10:00:00-03') like 'Ya no alcanza%',
  'con 8 h de margen, a las 10:00 ya no alcanza para hoy (18:00 > 17:30)');
update configuracion set anticipacion_cambio_horas = 0 where id = 1;

-- Fechas que no sirven
select pg_temp.esperar(motivo_cambio_fecha('2027-01-07', 0, null, timestamptz '2027-01-08 10:00:00-03') = 'La nueva fecha debe ser hoy o posterior.',
  'un día anterior a hoy se rechaza');
select pg_temp.esperar(motivo_cambio_fecha('2027-01-09', 0, null, timestamptz '2027-01-08 10:00:00-03') = 'No hay reparto ese día.',
  'sábado no es día de reparto, aunque sea el día siguiente');
select pg_temp.esperar(motivo_cambio_fecha('2027-06-28', 0, null, timestamptz '2027-06-28 08:00:00-03') = 'No hay reparto ese día.',
  'lunes feriado (28-jun-2027) no admite cambio a hoy');

-- Fecha futura: no depende del margen de hoy
select pg_temp.esperar(motivo_cambio_fecha('2027-01-11', 0, null, timestamptz '2027-01-08 17:40:00-03') is null,
  'lunes siguiente disponible aunque ya terminó el reparto del viernes');

-- La regla pública (24 h) no cambia: un pedido de cliente sigue sin poder entregarse hoy
select pg_temp.esperar(primera_fecha_entrega(timestamptz '2027-01-08 10:00:00-03') > '2027-01-08',
  'los pedidos públicos mantienen la anticipación mínima');

select 'OK cambio de fecha a hoy' as resultado;
