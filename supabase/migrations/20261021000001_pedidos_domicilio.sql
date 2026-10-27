-- =====================================================================
-- Etapa 4 · Pedidos a domicilio, calendario, planificación de reparto,
-- manifiestos y cierre de entregas.
--
-- Migración INCREMENTAL: no modifica ni borra datos de etapas anteriores.
--
-- Principios:
-- * Ningún dato comercial se inventa: lo no definido queda nulo / desactivado
--   y se configura desde el portal (calendario, horarios de atención, capacidad,
--   punto de salida, envases, medios de pago a domicilio).
-- * Los totales de un pedido los calcula la base (cotizar_pedido_domicilio), aunque
--   la función se llame directamente por la API: el navegador no fija precios.
-- * Estado operativo, confirmación, pago y planificación son ejes separados.
-- * Planificación idempotente: un pedido tiene a lo más una parada pendiente y cada
--   vehículo a lo más una ruta por fecha. Bloqueo contra ejecuciones simultáneas.
-- * Cada intento de entrega, reprogramación y corrección queda registrado.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 0. Permisos operativos (además del propietario)
--    Se otorgan SOLO desde SQL: select otorgar_permiso('correo', 'revisar_pagos');
-- ---------------------------------------------------------------------
create table autorizaciones (
  user_id   uuid not null references auth.users(id) on delete cascade,
  permiso   text not null check (permiso in ('revisar_pagos', 'confirmar_pedidos', 'planificar_rutas', 'corregir_entregas')),
  otorgado_en timestamptz not null default now(),
  primary key (user_id, permiso)
);

create or replace function tiene_permiso(p text) returns boolean
language sql stable security definer set search_path = public as $$
  select es_propietario() or exists (select 1 from autorizaciones where user_id = auth.uid() and permiso = p);
$$;

create or replace function otorgar_permiso(p_correo text, p_permiso text) returns void
language plpgsql security definer set search_path = public, auth as $$
declare v uuid;
begin
  select id into v from auth.users where lower(email) = lower(trim(p_correo));
  if v is null then raise exception 'No existe un usuario con el correo %', p_correo; end if;
  insert into autorizaciones (user_id, permiso) values (v, p_permiso) on conflict do nothing;
  insert into auditoria (actor, accion, entidad, entidad_id, detalle)
    values ('sistema', 'otorgar_permiso', 'autorizaciones', v::text, jsonb_build_object('permiso', p_permiso));
end $$;
revoke execute on function otorgar_permiso(text, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 1. Configuración operativa (nulos = aún no definido por la empresa)
-- ---------------------------------------------------------------------
alter table configuracion
  add column atencion_dias       int[] check (atencion_dias <@ array[1,2,3,4,5,6,7]),
  add column atencion_hora_inicio time,
  add column atencion_hora_fin    time,
  -- false mientras la empresa no confirme días de reparto y feriados (los valores iniciales son de demostración)
  add column calendario_confirmado boolean not null default false,
  add constraint configuracion_atencion_horas check (
    (atencion_hora_inicio is null and atencion_hora_fin is null) or (atencion_hora_fin > atencion_hora_inicio));

-- Días que se reparte aunque no sean días habituales de operación (p. ej. un sábado especial).
create table fechas_reparto_extra (
  fecha  date primary key,
  motivo text not null check (length(motivo) between 2 and 200)
);

create table configuracion_domicilio (
  id                        smallint primary key default 1 check (id = 1),
  habilitado                boolean not null default true,
  -- vacío = se usan los medios de pago generales de `configuracion`
  medios_pago               text[] not null default '{}' check (medios_pago <@ array['transferencia', 'efectivo']),
  -- Si un pedido confirmado por teléfono puede salir a reparto con el pago pendiente
  despachar_con_pago_pendiente boolean not null default true,
  monto_minimo_neto         bigint not null default 0 check (monto_minimo_neto >= 0),
  unidades_minimas          int not null default 0 check (unidades_minimas >= 0),
  max_unidades_por_pedido   int not null default 100 check (max_unidades_por_pedido > 0),
  -- Tope de carga (unidades de carga) por día. Null = sin tope configurado.
  capacidad_diaria_unidades numeric(8,2) check (capacidad_diaria_unidades > 0),
  max_pendientes_por_telefono int not null default 3 check (max_pendientes_por_telefono > 0),
  dias_reserva_max          int not null default 30 check (dias_reserva_max between 1 and 120),
  -- Punto de salida y regreso de los vehículos
  deposito_direccion        text check (length(deposito_direccion) <= 200),
  deposito_lat              numeric(9,6) check (deposito_lat between -90 and 90),
  deposito_lng              numeric(9,6) check (deposito_lng between -180 and 180),
  regresar_al_deposito      boolean not null default true,
  actualizado_por           uuid references auth.users(id),
  actualizado_en            timestamptz not null default now()
);
insert into configuracion_domicilio (id) values (1);
create trigger conf_dom_actor before update on configuracion_domicilio for each row execute function set_actor();
create trigger conf_dom_upd before update on configuracion_domicilio for each row execute function set_actualizado();

-- Productos: reglas de envases y carga (por defecto, sin envase retornable definido)
alter table productos
  add column retornable         boolean not null default false,
  add column precio_envase_neto bigint check (precio_envase_neto >= 0),
  add column unidades_carga     numeric(6,2) not null default 1 check (unidades_carga > 0),
  add column venta_domicilio    boolean not null default true;

-- ---------------------------------------------------------------------
-- 2. Calendario del negocio (no asume lunes a viernes: usa la configuración)
-- ---------------------------------------------------------------------
create or replace function zona_negocio() returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select zona_horaria from configuracion where id = 1), 'America/Santiago');
$$;

create or replace function hoy_negocio() returns date
language sql stable security definer set search_path = public as $$
  select (now() at time zone zona_negocio())::date;
$$;

-- Feriado (fechas_sin_entrega) gana sobre cualquier otra regla.
create or replace function es_dia_operativo(f date) returns boolean
language sql stable security definer set search_path = public as $$
  select not exists (select 1 from fechas_sin_entrega where fecha = f)
     and (extract(isodow from f)::int = any(coalesce((select dias_entrega from configuracion where id = 1), '{}'::int[]))
          or exists (select 1 from fechas_reparto_extra where fecha = f));
$$;

create or replace function siguiente_dia_operativo(f date) returns date
language plpgsql stable security definer set search_path = public as $$
declare d date := f;
begin
  for i in 1..180 loop
    d := d + 1;
    if es_dia_operativo(d) then return d; end if;
  end loop;
  return null;
end $$;

-- Igual que primeraFechaEntrega() del motor: anticipación, fin de la franja de entrega y calendario.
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
  if extract(hour from listo) >= c.hora_fin_entrega then d := d + 1; end if;
  if es_dia_operativo(d) then return d; end if;
  return siguiente_dia_operativo(d);
end $$;

-- ---------------------------------------------------------------------
-- 3. Pedidos a domicilio
-- ---------------------------------------------------------------------
create sequence pedido_domicilio_seq;

create table pedidos_domicilio (
  id                    uuid primary key default gen_random_uuid(),
  numero                text not null unique,
  creado_en             timestamptz not null default now(),
  idempotency_key       uuid not null unique,
  -- Solicitante
  solicitante_nombre    text not null check (length(solicitante_nombre) between 2 and 120),
  solicitante_telefono  text not null check (solicitante_telefono ~ '^\+56[2-9][0-9]{8}$'),
  solicitante_correo    text check (solicitante_correo ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' and length(solicitante_correo) <= 254),
  -- Destinatario
  mismo_receptor        boolean not null,
  destinatario_nombre   text not null check (length(destinatario_nombre) between 2 and 120),
  destinatario_telefono text not null check (destinatario_telefono ~ '^\+56[2-9][0-9]{8}$'),
  direccion             text not null check (length(direccion) between 5 and 200),
  comuna                text not null,
  referencias           text check (length(referencias) <= 300),
  instrucciones         text check (length(instrucciones) <= 500),
  lat                   numeric(9,6) check (lat between -90 and 90),
  lng                   numeric(9,6) check (lng between -180 and 180),
  geo_estado            text not null default 'pendiente' check (geo_estado in ('pendiente', 'ubicado', 'no_localizable')),
  geo_fuente            text check (geo_fuente in ('cliente', 'proveedor', 'manual')),
  geo_detalle           text check (length(geo_detalle) <= 200),
  -- Fechas
  fecha_solicitada      date not null,
  fecha_programada      date not null,
  -- Ejes de estado independientes
  estado                text not null default 'SOLICITADO'
                        check (estado in ('SOLICITADO', 'ENTREGADO', 'ANULADO', 'CAMBIO_DE_FECHA', 'NO_ENTREGADO')),
  confirmacion          text not null default 'pendiente' check (confirmacion in ('pendiente', 'confirmado')),
  metodo_confirmacion   text check (metodo_confirmacion in ('comprobante', 'telefono')),
  confirmado_por        uuid references auth.users(id),
  confirmado_en         timestamptz,
  nota_confirmacion     text check (length(nota_confirmacion) <= 500),
  medio_pago            text not null check (medio_pago in ('transferencia', 'efectivo')),
  pago_estado           text not null default 'pendiente' check (pago_estado in ('pendiente', 'en_revision', 'pagado', 'rechazado')),
  monto_pagado          bigint not null default 0 check (monto_pagado >= 0),
  -- Montos calculados por la base
  subtotal_neto         bigint not null,
  envases_neto          bigint not null default 0,
  despacho_neto         bigint not null,
  neto                  bigint not null,
  tasa_iva              numeric(5,4) not null,
  iva                   bigint not null,
  total                 bigint not null,
  condiciones           jsonb not null,
  observaciones         text check (length(observaciones) <= 500),
  notas_internas        text check (length(notas_internas) <= 2000),
  -- Cierre
  entregado_en          timestamptz,
  entregado_por         uuid,
  recibido_por          text check (length(recibido_por) <= 120),
  anulado_en            timestamptz,
  anulado_por           uuid references auth.users(id),
  motivo_anulacion      text check (length(motivo_anulacion) <= 500),
  actualizado_en        timestamptz not null default now(),
  check (neto = subtotal_neto + envases_neto + despacho_neto),
  check (total = neto + iva),
  check (confirmacion = 'pendiente' or metodo_confirmacion is not null),
  check (estado <> 'ENTREGADO' or (entregado_en is not null and recibido_por is not null)),
  check (estado <> 'ANULADO' or motivo_anulacion is not null)
);
create index on pedidos_domicilio (fecha_programada, estado, confirmacion);
create index on pedidos_domicilio (solicitante_telefono, creado_en);
create trigger pedidos_dom_upd before update on pedidos_domicilio for each row execute function set_actualizado();

create table lineas_pedido_domicilio (
  id                   uuid primary key default gen_random_uuid(),
  pedido_id            uuid not null references pedidos_domicilio(id),
  sku                  text not null,
  nombre               text not null,
  cantidad             int not null check (cantidad > 0),
  precio_unitario_neto bigint not null check (precio_unitario_neto >= 0),
  total_neto           bigint not null,
  retornable           boolean not null default false,
  envases_entregados   int not null default 0 check (envases_entregados >= 0),
  envases_comprados    int not null default 0 check (envases_comprados >= 0),
  precio_envase_neto   bigint,
  total_envases_neto   bigint not null default 0,
  unidades_carga       numeric(6,2) not null,
  check (total_neto = cantidad * precio_unitario_neto),
  check (envases_entregados + envases_comprados <= cantidad),
  check (total_envases_neto = envases_comprados * coalesce(precio_envase_neto, 0))
);
create index on lineas_pedido_domicilio (pedido_id);

-- Token de seguimiento del cliente (solo el hash). Sin políticas: inaccesible por la API.
create table pedidos_tokens (
  pedido_id  uuid primary key references pedidos_domicilio(id),
  token_hash bytea not null
);

-- Comprobantes: almacenamiento privado dentro de la base (sin enlaces públicos).
create table comprobantes_pago (
  id              uuid primary key default gen_random_uuid(),
  pedido_id       uuid not null references pedidos_domicilio(id),
  nombre_archivo  text not null check (length(nombre_archivo) between 1 and 120),
  tipo_mime       text not null check (tipo_mime in ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
  tamano          int not null check (tamano between 1 and 4194304),
  contenido       bytea not null,
  sha256          bytea not null,
  monto_declarado bigint check (monto_declarado >= 0),
  estado          text not null default 'pendiente' check (estado in ('pendiente', 'aprobado', 'rechazado')),
  revisado_por    uuid references auth.users(id),
  revisado_en     timestamptz,
  nota_revision   text check (length(nota_revision) <= 500),
  subido_en       timestamptz not null default now(),
  unique (pedido_id, sha256),
  check (estado = 'pendiente' or revisado_por is not null)
);

create table eventos_pedido (
  id         bigint generated always as identity primary key,
  pedido_id  uuid not null references pedidos_domicilio(id),
  tipo       text not null check (tipo in (
               'creado', 'comprobante_subido', 'comprobante_aprobado', 'comprobante_rechazado', 'confirmado_telefono',
               'pago_registrado', 'ubicacion_actualizada', 'asignado_ruta', 'retirado_ruta', 'movido_ruta',
               'CAMBIO_DE_FECHA', 'NO_ENTREGADO', 'ENTREGADO', 'ANULADO', 'cierre_revertido', 'nota')),
  detalle    jsonb not null default '{}'::jsonb check (pg_column_size(detalle) < 4000),
  actor      uuid references auth.users(id) default auth.uid(),
  actor_tipo text not null default 'sistema' check (actor_tipo in ('cliente', 'propietario', 'operador', 'repartidor', 'sistema')),
  creado_en  timestamptz not null default now()
);
create index on eventos_pedido (pedido_id, id);
create trigger eventos_pedido_inmutables before update or delete on eventos_pedido for each row execute function auditoria_inmutable();

-- ---------------------------------------------------------------------
-- 4. Flota y reparto
-- ---------------------------------------------------------------------
create table repartidores (
  id        uuid primary key default gen_random_uuid(),
  user_id   uuid unique references auth.users(id) on delete set null,
  nombre    text not null check (length(nombre) between 2 and 120),
  telefono  text check (length(telefono) <= 30),
  activo    boolean not null default true,
  creado_en timestamptz not null default now()
);

create table vehiculos (
  id                 uuid primary key default gen_random_uuid(),
  nombre             text not null check (length(nombre) between 1 and 80),
  patente            text check (length(patente) <= 12),
  capacidad_unidades numeric(8,2) not null check (capacidad_unidades > 0),
  repartidor_id      uuid references repartidores(id),
  activo             boolean not null default true,
  creado_en          timestamptz not null default now()
);

create or replace function mi_repartidor() returns uuid
language sql stable security definer set search_path = public as $$
  select id from repartidores where user_id = auth.uid() and activo;
$$;

create or replace function es_repartidor() returns boolean
language sql stable security definer set search_path = public as $$
  select mi_repartidor() is not null;
$$;

create or replace function actor_actual() returns text
language sql stable security definer set search_path = public as $$
  select case
    when auth.uid() is null then 'sistema'
    when es_propietario() then 'propietario'
    when exists (select 1 from repartidores where user_id = auth.uid() and activo) then 'repartidor'
    when exists (select 1 from autorizaciones where user_id = auth.uid()) then 'operador'
    else 'cliente' end;
$$;


create table ejecuciones_planificacion (
  id          uuid primary key default gen_random_uuid(),
  fecha       date not null,
  origen      text not null check (origen in ('automatico', 'manual')),
  iniciado_por uuid references auth.users(id),
  iniciada_en timestamptz not null default now(),
  terminada_en timestamptz,
  estado      text not null default 'en_curso' check (estado in ('en_curso', 'ok', 'con_observaciones', 'omitida', 'fallida')),
  asignados   int not null default 0,
  sin_asignar int not null default 0,
  sin_confirmar int not null default 0,
  observaciones jsonb not null default '[]'::jsonb,
  resumen     jsonb not null default '{}'::jsonb
);
create index on ejecuciones_planificacion (fecha, iniciada_en desc);

create table rutas (
  id            uuid primary key default gen_random_uuid(),
  fecha         date not null,
  numero        text not null unique,
  vehiculo_id   uuid not null references vehiculos(id),
  repartidor_id uuid references repartidores(id),
  estado        text not null default 'planificada' check (estado in ('planificada', 'en_reparto', 'cerrada', 'anulada')),
  orden_fuente  text not null default 'aproximado' check (orden_fuente in ('aproximado', 'proveedor', 'manual')),
  orden_detalle text check (length(orden_detalle) <= 300),
  distancia_m   int,
  duracion_s    int,
  ejecucion_id  uuid references ejecuciones_planificacion(id),
  creado_en     timestamptz not null default now(),
  iniciada_en   timestamptz,
  cerrada_en    timestamptz
);
-- Un manifiesto por vehículo y fecha: repetir la planificación no lo duplica.
create unique index ruta_por_vehiculo_fecha on rutas (fecha, vehiculo_id) where estado <> 'anulada';
create index on rutas (repartidor_id, fecha);

create table paradas (
  id         uuid primary key default gen_random_uuid(),
  ruta_id    uuid not null references rutas(id),
  pedido_id  uuid not null references pedidos_domicilio(id),
  fecha      date not null,
  orden      int not null,
  estado     text not null default 'pendiente' check (estado in ('pendiente', 'entregado', 'no_entregado', 'cambio_fecha', 'retirada')),
  carga      numeric(8,2) not null,
  cerrada_en timestamptz,
  creado_en  timestamptz not null default now()
);
-- Un pedido no puede estar dos veces en reparto pendiente (aunque se reprograme).
create unique index parada_pendiente_por_pedido on paradas (pedido_id) where estado = 'pendiente';
create index on paradas (ruta_id, orden);

create table intentos_entrega (
  id              uuid primary key default gen_random_uuid(),
  pedido_id       uuid not null references pedidos_domicilio(id),
  parada_id       uuid not null references paradas(id),
  ruta_id         uuid not null references rutas(id),
  fecha           date not null,
  resultado       text not null check (resultado in ('ENTREGADO', 'NO_ENTREGADO', 'CAMBIO_DE_FECHA')),
  motivo          text check (length(motivo) <= 500),
  receptor        text check (length(receptor) <= 120),
  observaciones   text check (length(observaciones) <= 500),
  nueva_fecha     date,
  pago_declarado  bigint check (pago_declarado >= 0),
  repartidor_id   uuid references repartidores(id),
  registrado_por  uuid references auth.users(id),
  registrado_en   timestamptz not null default now(),
  idempotency_key uuid not null unique,
  revertido_en    timestamptz,
  revertido_por   uuid references auth.users(id),
  motivo_reversion text check (length(motivo_reversion) <= 500),
  check (resultado <> 'ENTREGADO' or receptor is not null),
  check (resultado = 'ENTREGADO' or (motivo is not null and nueva_fecha is not null))
);
create index on intentos_entrega (pedido_id, registrado_en);
-- Un solo cierre vigente por parada (un cierre revertido por el propietario deja de contar).
create unique index intento_vigente_por_parada on intentos_entrega (parada_id) where revertido_en is null;

-- Secreto del proceso programado (solo hash). Sin políticas.
create table procesos_secretos (
  nombre      text primary key,
  hash        bytea not null,
  actualizado_en timestamptz not null default now()
);

create or replace function configurar_secreto_proceso(p_secreto text) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  if length(coalesce(p_secreto, '')) < 32 then raise exception 'El secreto debe tener al menos 32 caracteres'; end if;
  insert into procesos_secretos (nombre, hash) values ('planificacion', digest(p_secreto, 'sha256'))
    on conflict (nombre) do update set hash = excluded.hash, actualizado_en = now();
end $$;
revoke execute on function configurar_secreto_proceso(text) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 5. Cálculo de pedidos (fuente de verdad de los montos)
-- ---------------------------------------------------------------------
create or replace function carga_programada(f date, p_excluir uuid default null) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(sum(l.cantidad * l.unidades_carga), 0)
  from pedidos_domicilio p join lineas_pedido_domicilio l on l.pedido_id = p.id
  where p.fecha_programada = f and p.estado not in ('ANULADO', 'ENTREGADO') and p.id is distinct from p_excluir;
$$;

create or replace function carga_pedido(p_id uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(sum(cantidad * unidades_carga), 0) from lineas_pedido_domicilio where pedido_id = p_id;
$$;

-- null si la fecha sirve; si no, el motivo.
create or replace function motivo_fecha_no_disponible(f date, p_carga numeric, p_controlar_anticipacion boolean default true, p_excluir uuid default null)
returns text
language plpgsql stable security definer set search_path = public as $$
declare
  cd configuracion_domicilio;
begin
  select * into cd from configuracion_domicilio where id = 1;
  if f is null then return 'Indica una fecha de entrega.'; end if;
  if p_controlar_anticipacion and f < primera_fecha_entrega() then return 'La fecha no cumple la anticipación mínima.'; end if;
  if not p_controlar_anticipacion and f <= hoy_negocio() then return 'La nueva fecha debe ser posterior a hoy.'; end if;
  if f > hoy_negocio() + cd.dias_reserva_max then return 'La fecha está demasiado lejos.'; end if;
  if not es_dia_operativo(f) then return 'No hay reparto ese día.'; end if;
  if cd.capacidad_diaria_unidades is not null and carga_programada(f, p_excluir) + p_carga > cd.capacidad_diaria_unidades then
    return 'No queda capacidad de reparto para ese día.';
  end if;
  return null;
end $$;

-- Fechas que el formulario público puede ofrecer.
create or replace function fechas_disponibles(p_dias int default 21) returns table (fecha date, disponible boolean, motivo text)
language plpgsql stable security definer set search_path = public as $$
declare d date := primera_fecha_entrega();
begin
  for i in 0..least(greatest(p_dias, 1), 60) - 1 loop
    exit when d is null or d > hoy_negocio() + (select dias_reserva_max from configuracion_domicilio where id = 1);
    fecha := d;
    motivo := motivo_fecha_no_disponible(d, 0);
    disponible := motivo is null;
    return next;
    d := siguiente_dia_operativo(d);
  end loop;
end $$;

/*
  Calcula un pedido a partir de productos y cantidades. Los precios salen del catálogo
  activo; cualquier precio enviado por el cliente se ignora. Devuelve errores en vez de
  lanzar excepción para que el formulario los muestre.
  p_lineas: [{"productoId":"bid-20","cantidad":3,"envasesEntregados":3}]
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
  carga numeric := 0;
  despacho bigint;
  neto bigint;
  iva bigint;
begin
  select * into c from configuracion where id = 1;
  select * into cd from configuracion_domicilio where id = 1;
  if not cd.habilitado then errores := array_append(errores, 'Los pedidos a domicilio no están habilitados.'::text); end if;
  if jsonb_typeof(p_lineas) <> 'array' or jsonb_array_length(p_lineas) = 0 then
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
    v_ids := v_ids || (l ->> 'productoId');
    v_cant := (l ->> 'cantidad')::numeric::int;
    select * into p from productos where lower(sku) = lower(l ->> 'productoId') and activo and venta_domicilio;
    if not found then errores := errores || format('Producto no disponible: %s.', l ->> 'productoId'); continue; end if;
    if p.precio_neto is null or p.es_precio_demo then
      errores := errores || format('%s aún no tiene precio vigente.', p.nombre); continue;
    end if;
    v_ent := 0; v_comp := 0;
    if p.retornable then
      if jsonb_typeof(l -> 'envasesEntregados') is not null and jsonb_typeof(l -> 'envasesEntregados') <> 'number' then
        errores := errores || format('Envases a entregar no válidos para %s.', p.nombre); continue;
      end if;
      v_ent := coalesce(least(greatest(floor((l ->> 'envasesEntregados')::numeric), -1), 100000)::int, 0);
      if v_ent < 0 or v_ent > v_cant then errores := errores || format('Envases a entregar no válidos para %s.', p.nombre); continue; end if;
      v_comp := v_cant - v_ent;
      if v_comp > 0 and p.precio_envase_neto is null then
        errores := errores || format('Para %s debes entregar un envase vacío por cada bidón. La compra de envases nuevos aún no está disponible en línea.', p.nombre);
        continue;
      end if;
    end if;
    subtotal := subtotal + v_cant * p.precio_neto;
    envases := envases + v_comp * coalesce(p.precio_envase_neto, 0);
    unidades := unidades + v_cant;
    carga := carga + v_cant * p.unidades_carga;
    lineas := lineas || jsonb_build_object(
      'productoId', lower(p.sku), 'sku', p.sku, 'nombre', p.nombre, 'cantidad', v_cant,
      'precioUnitarioNeto', p.precio_neto, 'totalNeto', v_cant * p.precio_neto,
      'retornable', p.retornable, 'envasesEntregados', v_ent, 'envasesComprados', v_comp,
      'precioEnvaseNeto', p.precio_envase_neto, 'totalEnvasesNeto', v_comp * coalesce(p.precio_envase_neto, 0),
      'unidadesCarga', p.unidades_carga);
  end loop;

  select costo_despacho_neto into despacho from cobertura_comunas
    where activa and texto_busqueda(comuna) = texto_busqueda(trim(coalesce(p_comuna, '')));
  if despacho is null then errores := errores || format('No tenemos despacho configurado para la comuna "%s".', coalesce(p_comuna, '')); end if;
  if unidades > cd.max_unidades_por_pedido then
    errores := errores || format('Para más de %s unidades, contáctanos directamente.', cd.max_unidades_por_pedido);
  end if;
  if unidades < cd.unidades_minimas then errores := errores || format('El pedido mínimo es de %s unidades.', cd.unidades_minimas); end if;
  if subtotal < cd.monto_minimo_neto then errores := array_append(errores, 'El pedido no alcanza el monto mínimo.'::text); end if;

  if array_length(errores, 1) > 0 then
    return jsonb_build_object('ok', false, 'errores', to_jsonb(errores));
  end if;
  neto := subtotal + envases + despacho;
  iva := round(neto * c.tasa_iva);
  return jsonb_build_object(
    'ok', true, 'lineas', lineas, 'subtotalNeto', subtotal, 'envasesNeto', envases, 'despachoNeto', despacho,
    'neto', neto, 'tasaIva', c.tasa_iva, 'iva', iva, 'total', neto + iva, 'unidades', unidades, 'carga', carga);
end $$;

-- Normaliza un teléfono chileno a +56XXXXXXXXX (null si no es válido).
create or replace function telefono_cl(t text) returns text
language sql immutable parallel safe as $$
  select case
    when regexp_replace(coalesce(t, ''), '\D', '', 'g') ~ '^56[2-9][0-9]{8}$' then '+' || regexp_replace(t, '\D', '', 'g')
    when regexp_replace(coalesce(t, ''), '\D', '', 'g') ~ '^[2-9][0-9]{8}$' then '+56' || regexp_replace(t, '\D', '', 'g')
  end;
$$;

/*
  Crea un pedido sin cuenta. Valida todo en la base, calcula los montos, aplica
  anti-duplicados (idempotency_key) y límites por teléfono. Devuelve el número y un
  token de seguimiento (solo se guarda su hash).
*/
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
begin
  select * into cd from configuracion_domicilio where id = 1;
  select * into c from configuracion where id = 1;
  begin
    v_key := (p ->> 'idempotencyKey')::uuid;
  exception when others then v_key := null;
  end;
  if v_key is null then raise exception 'Falta la clave del envío' using errcode = '22023'; end if;

  -- Reintento del mismo envío: devuelve el pedido ya creado (sin token nuevo).
  select * into existente from pedidos_domicilio where idempotency_key = v_key;
  if found then
    return jsonb_build_object('ok', true, 'repetido', true, 'numero', existente.numero, 'total', existente.total,
      'fechaProgramada', existente.fecha_programada, 'medioPago', existente.medio_pago);
  end if;

  if not cd.habilitado then raise exception 'Los pedidos a domicilio no están habilitados' using errcode = '22023'; end if;

  -- Límite global contra abuso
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

  -- Ubicación compartida por el cliente: solo si cae dentro de la Región Metropolitana (aprox.)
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
    subtotal_neto, envases_neto, despacho_neto, neto, tasa_iva, iva, total, condiciones, observaciones)
  values (
    v_numero, v_key, trim(p ->> 'solicitanteNombre'), v_tel_s, nullif(lower(trim(p ->> 'solicitanteCorreo')), ''), v_mismo,
    case when v_mismo then trim(p ->> 'solicitanteNombre') else trim(p ->> 'destinatarioNombre') end, v_tel_d,
    trim(p ->> 'direccion'), v_comuna, nullif(trim(p ->> 'referencias'), ''), nullif(trim(p ->> 'instrucciones'), ''),
    v_lat, v_lng, case when v_lat is null then 'pendiente' else 'ubicado' end, case when v_lat is null then null else 'cliente' end,
    v_fecha, v_fecha, v_medio,
    (cot ->> 'subtotalNeto')::bigint, (cot ->> 'envasesNeto')::bigint, (cot ->> 'despachoNeto')::bigint,
    (cot ->> 'neto')::bigint, (cot ->> 'tasaIva')::numeric, (cot ->> 'iva')::bigint, (cot ->> 'total')::bigint,
    jsonb_build_object('tasaIva', c.tasa_iva, 'despachoComuna', cot -> 'despachoNeto', 'despacharConPagoPendiente', cd.despachar_con_pago_pendiente,
                       'horaInicioEntrega', c.hora_inicio_entrega, 'horaFinEntrega', c.hora_fin_entrega),
    nullif(trim(p ->> 'observaciones'), ''))
  returning id into v_id;

  for ln in select * from jsonb_array_elements(cot -> 'lineas') loop
    insert into lineas_pedido_domicilio (pedido_id, sku, nombre, cantidad, precio_unitario_neto, total_neto, retornable,
      envases_entregados, envases_comprados, precio_envase_neto, total_envases_neto, unidades_carga)
    values (v_id, ln ->> 'sku', ln ->> 'nombre', (ln ->> 'cantidad')::int, (ln ->> 'precioUnitarioNeto')::bigint, (ln ->> 'totalNeto')::bigint,
      (ln ->> 'retornable')::boolean, (ln ->> 'envasesEntregados')::int, (ln ->> 'envasesComprados')::int,
      (ln ->> 'precioEnvaseNeto')::bigint, (ln ->> 'totalEnvasesNeto')::bigint, (ln ->> 'unidadesCarga')::numeric);
  end loop;

  v_token := encode(gen_random_bytes(24), 'hex');
  insert into pedidos_tokens (pedido_id, token_hash) values (v_id, digest(v_token, 'sha256'));
  insert into eventos_pedido (pedido_id, tipo, detalle, actor, actor_tipo)
    values (v_id, 'creado', jsonb_build_object('total', (cot ->> 'total')::bigint, 'fecha', v_fecha, 'medioPago', v_medio), auth.uid(), 'cliente');

  return jsonb_build_object('ok', true, 'repetido', false, 'numero', v_numero, 'token', v_token, 'total', (cot ->> 'total')::bigint,
    'fechaProgramada', v_fecha, 'medioPago', v_medio);
exception
  when unique_violation then
    -- Dos envíos simultáneos con la misma clave: devuelve el que quedó guardado.
    select * into existente from pedidos_domicilio where idempotency_key = v_key;
    if found then
      return jsonb_build_object('ok', true, 'repetido', true, 'numero', existente.numero, 'total', existente.total,
        'fechaProgramada', existente.fecha_programada, 'medioPago', existente.medio_pago);
    end if;
    raise;
end $$;

-- Verifica el token de seguimiento de un pedido. Devuelve el id o null.
create or replace function pedido_por_token(p_numero text, p_token text) returns uuid
language sql stable security definer set search_path = public, extensions as $$
  select p.id from pedidos_domicilio p join pedidos_tokens t on t.pedido_id = p.id
  where p.numero = upper(trim(p_numero)) and t.token_hash = digest(coalesce(p_token, ''), 'sha256');
$$;
revoke execute on function pedido_por_token(text, text) from public, anon, authenticated;

-- Seguimiento del cliente: solo con su token y solo datos del propio pedido.
create or replace function consultar_pedido_publico(p_numero text, p_token text) returns jsonb
language plpgsql stable security definer set search_path = public, extensions as $$
declare
  v uuid := pedido_por_token(p_numero, p_token);
  p pedidos_domicilio;
begin
  if v is null then return null; end if;
  select * into p from pedidos_domicilio where id = v;
  return jsonb_build_object(
    'numero', p.numero, 'creadoEn', p.creado_en, 'estado', p.estado, 'confirmacion', p.confirmacion,
    'pagoEstado', p.pago_estado, 'medioPago', p.medio_pago, 'fechaSolicitada', p.fecha_solicitada,
    'fechaProgramada', p.fecha_programada, 'total', p.total, 'comuna', p.comuna,
    'lineas', (select coalesce(jsonb_agg(jsonb_build_object('nombre', nombre, 'cantidad', cantidad) order by nombre), '[]'::jsonb)
               from lineas_pedido_domicilio where pedido_id = v),
    'comprobantes', (select coalesce(jsonb_agg(jsonb_build_object('nombre', nombre_archivo, 'estado', estado, 'subidoEn', subido_en) order by subido_en), '[]'::jsonb)
                     from comprobantes_pago where pedido_id = v),
    'montoPagado', p.monto_pagado,
    -- Datos para transferir: solo a quien tiene el token del pedido y solo si la empresa los cargó.
    'transferencia', (select case when p.medio_pago = 'transferencia' and cc.banco is not null and cc.numero_cuenta is not null then
                        jsonb_build_object('banco', cc.banco, 'tipoCuenta', cc.tipo_cuenta, 'numeroCuenta', cc.numero_cuenta,
                                           'titular', cc.titular_cuenta, 'rut', cc.rut_titular, 'correo', cc.correo_pagos) end
                      from configuracion_cotizacion cc where cc.id = 1));
end $$;

-- Solo indica si hay datos bancarios cargados (los datos se entregan en el seguimiento, con token).
create or replace function hay_datos_transferencia() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from configuracion_cotizacion where id = 1 and banco is not null and numero_cuenta is not null);
$$;

-- Subida del comprobante por el cliente. NO aprueba el pago: queda "en revisión".
create or replace function subir_comprobante(p_numero text, p_token text, p_nombre text, p_tipo text, p_contenido_b64 text, p_monto bigint default null)
returns jsonb
language plpgsql volatile security definer set search_path = public, extensions as $$
declare
  v uuid := pedido_por_token(p_numero, p_token);
  p pedidos_domicilio;
  b bytea;
  cabecera text;
  n int;
begin
  if v is null then raise exception 'Pedido no encontrado' using errcode = 'P0002'; end if;
  select * into p from pedidos_domicilio where id = v for update;
  if p.estado in ('ANULADO', 'ENTREGADO') then raise exception 'Este pedido ya no admite comprobantes' using errcode = '22023'; end if;
  select count(*) into n from comprobantes_pago where pedido_id = v;
  if n >= 5 then raise exception 'Ya subiste el máximo de comprobantes para este pedido' using errcode = '22023'; end if;
  begin
    b := decode(p_contenido_b64, 'base64');
  exception when others then raise exception 'Archivo no válido' using errcode = '22023';
  end;
  if octet_length(b) = 0 or octet_length(b) > 4194304 then raise exception 'El archivo debe pesar menos de 4 MB' using errcode = '22023'; end if;
  cabecera := encode(substring(b from 1 for 12), 'hex');
  if not (
       (p_tipo = 'image/jpeg' and cabecera like 'ffd8ff%')
    or (p_tipo = 'image/png' and cabecera like '89504e470d0a1a0a%')
    or (p_tipo = 'application/pdf' and cabecera like '25504446%')
    or (p_tipo = 'image/webp' and cabecera like '52494646________57454250%')) then
    raise exception 'Formato no permitido. Sube una imagen JPG, PNG, WEBP o un PDF.' using errcode = '22023';
  end if;
  insert into comprobantes_pago (pedido_id, nombre_archivo, tipo_mime, tamano, contenido, sha256, monto_declarado)
    values (v, left(regexp_replace(coalesce(nullif(trim(p_nombre), ''), 'comprobante'), '[^A-Za-z0-9._ -]', '_', 'g'), 120),
            p_tipo, octet_length(b), b, digest(b, 'sha256'), p_monto)
    on conflict (pedido_id, sha256) do nothing;
  if not found then return jsonb_build_object('ok', true, 'repetido', true); end if;
  if p.pago_estado in ('pendiente', 'rechazado') then
    update pedidos_domicilio set pago_estado = 'en_revision' where id = v;
  end if;
  insert into eventos_pedido (pedido_id, tipo, detalle, actor, actor_tipo)
    values (v, 'comprobante_subido', jsonb_build_object('tamano', octet_length(b), 'tipo', p_tipo, 'montoDeclarado', p_monto), auth.uid(), 'cliente');
  return jsonb_build_object('ok', true, 'repetido', false);
end $$;

-- ---------------------------------------------------------------------
-- 6. Gestión (propietario o permisos otorgados)
-- ---------------------------------------------------------------------
create or replace function exigir(p_permiso text) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not tiene_permiso(p_permiso) then
    raise exception 'No autorizado' using errcode = '42501';
  end if;
end $$;

create or replace function registrar_evento_pedido(p_pedido uuid, p_tipo text, p_detalle jsonb default '{}'::jsonb) returns void
language sql security definer set search_path = public as $$
  insert into eventos_pedido (pedido_id, tipo, detalle, actor, actor_tipo) values (p_pedido, p_tipo, coalesce(p_detalle, '{}'::jsonb), auth.uid(), actor_actual());
$$;
revoke execute on function registrar_evento_pedido(uuid, text, jsonb) from public, anon, authenticated;

create or replace function confirmar_pedido_telefono(p_id uuid, p_nota text) returns void
language plpgsql security definer set search_path = public as $$
declare p pedidos_domicilio;
begin
  perform exigir('confirmar_pedidos');
  if length(trim(coalesce(p_nota, ''))) < 3 then raise exception 'Anota con quién hablaste y qué se acordó' using errcode = '22023'; end if;
  select * into p from pedidos_domicilio where id = p_id for update;
  if not found then raise exception 'Pedido no encontrado' using errcode = 'P0002'; end if;
  if p.estado <> 'SOLICITADO' then raise exception 'Solo se confirma un pedido solicitado' using errcode = '22023'; end if;
  if p.confirmacion = 'confirmado' then raise exception 'El pedido ya está confirmado' using errcode = '22023'; end if;
  update pedidos_domicilio set confirmacion = 'confirmado', metodo_confirmacion = 'telefono', confirmado_por = auth.uid(),
    confirmado_en = now(), nota_confirmacion = left(trim(p_nota), 500) where id = p_id;
  perform registrar_evento_pedido(p_id, 'confirmado_telefono', jsonb_build_object('nota', left(trim(p_nota), 500), 'pagoEstado', p.pago_estado));
end $$;

-- Revisión de un comprobante: aprobar confirma el pedido y registra el pago; rechazar no lo confirma.
create or replace function revisar_comprobante(p_id uuid, p_aprobar boolean, p_monto bigint, p_nota text) returns void
language plpgsql security definer set search_path = public as $$
declare
  cp comprobantes_pago;
  p pedidos_domicilio;
begin
  perform exigir('revisar_pagos');
  select * into cp from comprobantes_pago where id = p_id for update;
  if not found then raise exception 'Comprobante no encontrado' using errcode = 'P0002'; end if;
  if cp.estado <> 'pendiente' then raise exception 'El comprobante ya fue revisado' using errcode = '22023'; end if;
  select * into p from pedidos_domicilio where id = cp.pedido_id for update;
  if p_aprobar then
    if p_monto is null or p_monto <= 0 then raise exception 'Indica el monto verificado en la cuenta' using errcode = '22023'; end if;
    update comprobantes_pago set estado = 'aprobado', revisado_por = auth.uid(), revisado_en = now(), nota_revision = p_nota where id = p_id;
    update pedidos_domicilio set
      monto_pagado = monto_pagado + p_monto,
      pago_estado = case when monto_pagado + p_monto >= total then 'pagado' else 'pendiente' end,
      confirmacion = 'confirmado',
      metodo_confirmacion = coalesce(metodo_confirmacion, 'comprobante'),
      confirmado_por = coalesce(confirmado_por, auth.uid()),
      confirmado_en = coalesce(confirmado_en, now())
    where id = p.id and estado <> 'ANULADO';
    perform registrar_evento_pedido(p.id, 'comprobante_aprobado', jsonb_build_object('monto', p_monto, 'nota', p_nota));
  else
    if length(trim(coalesce(p_nota, ''))) < 3 then raise exception 'Indica el motivo del rechazo' using errcode = '22023'; end if;
    update comprobantes_pago set estado = 'rechazado', revisado_por = auth.uid(), revisado_en = now(), nota_revision = p_nota where id = p_id;
    if not exists (select 1 from comprobantes_pago where pedido_id = p.id and estado = 'pendiente') and p.pago_estado = 'en_revision' then
      update pedidos_domicilio set pago_estado = 'rechazado' where id = p.id;
    end if;
    perform registrar_evento_pedido(p.id, 'comprobante_rechazado', jsonb_build_object('nota', p_nota));
  end if;
end $$;

create or replace function registrar_pago(p_id uuid, p_monto bigint, p_medio text, p_nota text) returns void
language plpgsql security definer set search_path = public as $$
declare p pedidos_domicilio;
begin
  perform exigir('revisar_pagos');
  if p_monto is null or p_monto <= 0 then raise exception 'Monto no válido' using errcode = '22023'; end if;
  if p_medio not in ('transferencia', 'efectivo') then raise exception 'Medio no válido' using errcode = '22023'; end if;
  select * into p from pedidos_domicilio where id = p_id for update;
  if not found then raise exception 'Pedido no encontrado' using errcode = 'P0002'; end if;
  update pedidos_domicilio set monto_pagado = monto_pagado + p_monto,
    pago_estado = case when monto_pagado + p_monto >= total then 'pagado' else pago_estado end where id = p_id;
  perform registrar_evento_pedido(p_id, 'pago_registrado', jsonb_build_object('monto', p_monto, 'medio', p_medio, 'nota', p_nota));
end $$;

create or replace function actualizar_ubicacion(p_id uuid, p_lat numeric, p_lng numeric, p_fuente text, p_detalle text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform exigir('planificar_rutas');
  if p_fuente not in ('proveedor', 'manual') then raise exception 'Fuente no válida' using errcode = '22023'; end if;
  if p_lat is null or p_lng is null then
    update pedidos_domicilio set lat = null, lng = null, geo_estado = 'no_localizable', geo_fuente = p_fuente, geo_detalle = left(p_detalle, 200) where id = p_id;
  else
    if p_lat not between -34.4 and -32.8 or p_lng not between -71.8 and -69.7 then
      raise exception 'Las coordenadas quedan fuera de la Región Metropolitana' using errcode = '22023';
    end if;
    update pedidos_domicilio set lat = p_lat, lng = p_lng, geo_estado = 'ubicado', geo_fuente = p_fuente, geo_detalle = left(p_detalle, 200) where id = p_id;
  end if;
  if not found then raise exception 'Pedido no encontrado' using errcode = 'P0002'; end if;
  perform registrar_evento_pedido(p_id, 'ubicacion_actualizada', jsonb_build_object('lat', p_lat, 'lng', p_lng, 'fuente', p_fuente, 'detalle', p_detalle));
end $$;

create or replace function actualizar_notas_pedido(p_id uuid, p_notas text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform exigir('confirmar_pedidos');
  update pedidos_domicilio set notas_internas = nullif(left(trim(p_notas), 2000), '') where id = p_id;
  if not found then raise exception 'Pedido no encontrado' using errcode = 'P0002'; end if;
  perform registrar_evento_pedido(p_id, 'nota', jsonb_build_object('notas', left(trim(p_notas), 300)));
end $$;

-- Saca una parada pendiente de su ruta (queda como "retirada" en el historial).
create or replace function _retirar_parada_pendiente(p_pedido uuid, p_motivo text) returns void
language plpgsql security definer set search_path = public as $$
declare pa paradas;
begin
  select * into pa from paradas where pedido_id = p_pedido and estado = 'pendiente' for update;
  if found then
    update paradas set estado = 'retirada', cerrada_en = now() where id = pa.id;
    perform registrar_evento_pedido(p_pedido, 'retirado_ruta', jsonb_build_object('ruta', pa.ruta_id, 'motivo', p_motivo));
  end if;
end $$;
revoke execute on function _retirar_parada_pendiente(uuid, text) from public, anon, authenticated;

create or replace function anular_pedido(p_id uuid, p_motivo text) returns void
language plpgsql security definer set search_path = public as $$
declare p pedidos_domicilio;
begin
  perform exigir('corregir_entregas');
  if length(trim(coalesce(p_motivo, ''))) < 3 then raise exception 'Indica el motivo de la anulación' using errcode = '22023'; end if;
  select * into p from pedidos_domicilio where id = p_id for update;
  if not found then raise exception 'Pedido no encontrado' using errcode = 'P0002'; end if;
  if p.estado in ('ANULADO', 'ENTREGADO') then raise exception 'El pedido ya está %', lower(p.estado) using errcode = '22023'; end if;
  perform _retirar_parada_pendiente(p_id, 'Pedido anulado');
  update pedidos_domicilio set estado = 'ANULADO', anulado_en = now(), anulado_por = auth.uid(), motivo_anulacion = left(trim(p_motivo), 500) where id = p_id;
  perform registrar_evento_pedido(p_id, 'ANULADO', jsonb_build_object('motivo', left(trim(p_motivo), 500)));
end $$;

-- CAMBIO_DE_FECHA solicitado al propietario (fuera de la ruta).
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
  v_motivo := motivo_fecha_no_disponible(p_fecha, carga_pedido(p_id), false, p_id);
  if v_motivo is not null then raise exception '%', v_motivo using errcode = '22023'; end if;
  perform _retirar_parada_pendiente(p_id, 'Cambio de fecha');
  update pedidos_domicilio set estado = 'SOLICITADO', fecha_programada = p_fecha where id = p_id;
  perform registrar_evento_pedido(p_id, 'CAMBIO_DE_FECHA', jsonb_build_object('de', p.fecha_programada, 'a', p_fecha, 'motivo', left(trim(p_motivo), 500)));
end $$;

-- ---------------------------------------------------------------------
-- 7. Planificación de reparto (idempotente)
-- ---------------------------------------------------------------------
-- Distancia en línea recta (km). Solo para un orden APROXIMADO cuando no hay proveedor de rutas.
create or replace function distancia_km(lat1 numeric, lng1 numeric, lat2 numeric, lng2 numeric) returns double precision
language sql immutable parallel safe as $$
  select 6371 * 2 * asin(sqrt(power(sin(radians((lat2 - lat1)::float8) / 2), 2)
    + cos(radians(lat1::float8)) * cos(radians(lat2::float8)) * power(sin(radians((lng2 - lng1)::float8) / 2), 2)));
$$;

/*
  Orden aproximado de las paradas pendientes de una ruta: vecino más cercano en línea
  recta desde el punto de salida; las paradas sin coordenadas van al final por comuna.
  NO es una ruta óptima: no considera calles ni tráfico. Respeta un orden manual.
*/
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
  delete from _pend;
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
revoke execute on function _ordenar_aproximado(uuid) from public, anon, authenticated;

create or replace function _numero_ruta(p_fecha date) returns text
language sql volatile security definer set search_path = public as $$
  select 'R-' || to_char(p_fecha, 'YYYYMMDD') || '-' || lpad((count(*) + 1)::text, 2, '0') from rutas where fecha = p_fecha;
$$;
revoke execute on function _numero_ruta(date) from public, anon, authenticated;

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
begin
  if p_fecha is null then raise exception 'Indica la fecha' using errcode = '22023'; end if;
  -- Evita ejecuciones simultáneas para la misma fecha.
  if not pg_try_advisory_xact_lock(hashtext('planificar_reparto'), hashtext(p_fecha::text)) then
    insert into ejecuciones_planificacion (fecha, origen, iniciado_por, estado, terminada_en, observaciones)
      values (p_fecha, p_origen, auth.uid(), 'omitida', now(), '["Otra planificación para esta fecha estaba en curso"]');
    return jsonb_build_object('estado', 'omitida', 'motivo', 'Otra planificación para esta fecha estaba en curso');
  end if;
  select * into cd from configuracion_domicilio where id = 1;
  insert into ejecuciones_planificacion (fecha, origen, iniciado_por) values (p_fecha, p_origen, auth.uid()) returning id into ej;

  -- Rutas disponibles: vehículos activos con repartidor activo y ruta planificada (o sin ruta aún).
  create temp table if not exists _rutas (ruta uuid, vehiculo uuid, repartidor uuid, capacidad numeric, carga numeric, comunas text[]) on commit drop;
  delete from _rutas;
  select exists (select 1 from vehiculos ve join repartidores rp on rp.id = ve.repartidor_id where ve.activo and rp.activo) into hay_vehiculos;
  for v in
    select ve.id, ve.capacidad_unidades, ve.repartidor_id from vehiculos ve join repartidores rp on rp.id = ve.repartidor_id
    where ve.activo and rp.activo order by ve.nombre, ve.id
  loop
    select id into r_id from rutas where fecha = p_fecha and vehiculo_id = v.id and estado <> 'anulada';
    if r_id is not null and (select estado from rutas where id = r_id) <> 'planificada' then
      continue; -- Rutas iniciadas o cerradas no se modifican automáticamente.
    end if;
    -- El manifiesto se crea recién cuando el vehículo recibe su primera parada.
    insert into _rutas
      select r_id, v.id, v.repartidor_id, v.capacidad_unidades,
             coalesce((select sum(carga) from paradas where ruta_id = r_id and estado <> 'retirada'), 0),
             coalesce((select array_agg(distinct pdx.comuna) from paradas px join pedidos_domicilio pdx on pdx.id = px.pedido_id
                       where px.ruta_id = r_id and px.estado <> 'retirada'), '{}');
  end loop;
  if not hay_vehiculos then obs := obs || '"No hay vehículos activos con repartidor asignado"'::jsonb; end if;

  -- Pedidos que deben salir esa fecha y aún no están en una ruta.
  for pd in
    select p.id, p.numero, p.comuna, carga_pedido(p.id) as carga
    from pedidos_domicilio p
    where p.fecha_programada = p_fecha and p.estado = 'SOLICITADO' and p.confirmacion = 'confirmado'
      and (cd.despachar_con_pago_pendiente or p.pago_estado = 'pagado')
      and not exists (select 1 from paradas x where x.pedido_id = p.id and x.estado = 'pendiente')
    order by p.comuna, p.creado_en, p.id
  loop
    elegido := null;
    -- 1) Vehículo que ya visita la comuna y tiene capacidad; 2) el vehículo con más capacidad libre.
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

-- Ejecución manual desde el portal.
create or replace function planificar_reparto(p_fecha date) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform exigir('planificar_rutas');
  return _planificar_reparto(p_fecha, 'manual');
end $$;

/*
  Ejecución programada (n8n, Netlify o pg_cron). Requiere el secreto configurado con
  configurar_secreto_proceso(). Sin fecha, planifica el día de HOY en la hora del negocio,
  por lo que dos disparos el mismo día (p. ej. por el cambio de horario) son inofensivos.
*/
create or replace function ejecutar_planificacion_programada(p_secreto text, p_fecha date default null) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare h bytea;
begin
  select hash into h from procesos_secretos where nombre = 'planificacion';
  if h is null or p_secreto is null or digest(p_secreto, 'sha256') <> h then
    raise exception 'No autorizado' using errcode = '42501';
  end if;
  return _planificar_reparto(coalesce(p_fecha, hoy_negocio()), 'automatico');
end $$;

-- Pedidos confirmados para una fecha que no están en ninguna ruta (p. ej. confirmados después de las 00:30).
create or replace function pedidos_sin_asignar(p_fecha date)
returns table (id uuid, numero text, comuna text, carga numeric, pago_estado text, confirmado_en timestamptz)
language sql stable security definer set search_path = public as $$
  select p.id, p.numero, p.comuna, carga_pedido(p.id), p.pago_estado, p.confirmado_en
  from pedidos_domicilio p
  where tiene_permiso('planificar_rutas') and p.fecha_programada = p_fecha and p.estado = 'SOLICITADO' and p.confirmacion = 'confirmado'
    and not exists (select 1 from paradas x where x.pedido_id = p.id and x.estado = 'pendiente')
  order by p.comuna, p.numero;
$$;

create or replace function crear_ruta(p_fecha date, p_vehiculo uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v vehiculos;
  r uuid;
begin
  perform exigir('planificar_rutas');
  select * into v from vehiculos where id = p_vehiculo and activo;
  if not found then raise exception 'Vehículo no disponible' using errcode = '22023'; end if;
  select id into r from rutas where fecha = p_fecha and vehiculo_id = p_vehiculo and estado <> 'anulada';
  if r is not null then return r; end if;
  insert into rutas (fecha, numero, vehiculo_id, repartidor_id, orden_fuente)
    values (p_fecha, _numero_ruta(p_fecha), p_vehiculo, v.repartidor_id, 'manual') returning id into r;
  return r;
end $$;

-- Incorpora manualmente un pedido confirmado a una ruta (planificada o en reparto).
create or replace function agregar_a_ruta(p_pedido uuid, p_ruta uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  p pedidos_domicilio;
  r rutas;
  v_carga numeric;
begin
  perform exigir('planificar_rutas');
  select * into p from pedidos_domicilio where id = p_pedido for update;
  if not found then raise exception 'Pedido no encontrado' using errcode = 'P0002'; end if;
  select * into r from rutas where id = p_ruta for update;
  if not found or r.estado not in ('planificada', 'en_reparto') then raise exception 'La ruta no admite paradas' using errcode = '22023'; end if;
  if p.estado <> 'SOLICITADO' or p.confirmacion <> 'confirmado' then
    raise exception 'Solo se agregan pedidos solicitados y confirmados' using errcode = '22023';
  end if;
  if p.fecha_programada <> r.fecha then
    raise exception 'El pedido está programado para otra fecha; reprográmalo primero' using errcode = '22023';
  end if;
  if exists (select 1 from paradas where pedido_id = p_pedido and estado = 'pendiente') then
    raise exception 'El pedido ya está en una ruta' using errcode = '23505';
  end if;
  v_carga := carga_pedido(p_pedido);
  insert into paradas (ruta_id, pedido_id, fecha, orden, carga)
    values (p_ruta, p_pedido, r.fecha, coalesce((select max(orden) from paradas where ruta_id = p_ruta), 0) + 1, v_carga);
  perform registrar_evento_pedido(p_pedido, 'asignado_ruta', jsonb_build_object('ruta', p_ruta, 'fecha', r.fecha, 'origen', 'manual'));
  if (select coalesce(sum(carga), 0) from paradas where ruta_id = p_ruta and estado <> 'retirada')
     > (select capacidad_unidades from vehiculos where id = r.vehiculo_id) then
    perform registrar_evento_pedido(p_pedido, 'nota', '{"aviso":"La ruta supera la capacidad configurada del vehículo"}');
  end if;
end $$;

-- Mueve una parada pendiente a otra ruta de la misma fecha.
create or replace function mover_parada(p_parada uuid, p_ruta_destino uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  pa paradas;
  r rutas;
begin
  perform exigir('planificar_rutas');
  select * into pa from paradas where id = p_parada for update;
  if not found or pa.estado <> 'pendiente' then raise exception 'Solo se mueven paradas pendientes' using errcode = '22023'; end if;
  select * into r from rutas where id = p_ruta_destino;
  if not found or r.estado not in ('planificada', 'en_reparto') or r.fecha <> pa.fecha then
    raise exception 'La ruta de destino no es válida para esta fecha' using errcode = '22023';
  end if;
  if r.id = pa.ruta_id then return; end if;
  update paradas set ruta_id = r.id, orden = coalesce((select max(orden) from paradas where ruta_id = r.id), 0) + 1 where id = p_parada;
  update rutas set orden_fuente = 'manual', orden_detalle = 'Ajustado manualmente' where id in (pa.ruta_id, r.id) and estado = 'planificada';
  perform registrar_evento_pedido(pa.pedido_id, 'movido_ruta', jsonb_build_object('de', pa.ruta_id, 'a', r.id));
end $$;

-- Quita una parada pendiente de la ruta: el pedido vuelve a "pendiente de asignación".
create or replace function retirar_parada(p_parada uuid, p_motivo text) returns void
language plpgsql security definer set search_path = public as $$
declare pa paradas;
begin
  perform exigir('planificar_rutas');
  select * into pa from paradas where id = p_parada;
  if not found or pa.estado <> 'pendiente' then raise exception 'Solo se retiran paradas pendientes' using errcode = '22023'; end if;
  perform _retirar_parada_pendiente(pa.pedido_id, coalesce(nullif(trim(p_motivo), ''), 'Retirada manualmente'));
end $$;

-- Fija el orden de las paradas pendientes (manual o calculado por un proveedor de rutas).
create or replace function reordenar_ruta(p_ruta uuid, p_paradas uuid[], p_fuente text, p_detalle text default null,
                                          p_distancia int default null, p_duracion int default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  r rutas;
  base int;
  pend int;
begin
  perform exigir('planificar_rutas');
  if p_fuente not in ('manual', 'proveedor') then raise exception 'Fuente no válida' using errcode = '22023'; end if;
  select * into r from rutas where id = p_ruta for update;
  if not found or r.estado not in ('planificada', 'en_reparto') then raise exception 'La ruta no se puede reordenar' using errcode = '22023'; end if;
  select count(*) into pend from paradas where ruta_id = p_ruta and estado = 'pendiente';
  if pend <> coalesce(array_length(p_paradas, 1), 0)
     or pend <> (select count(*) from paradas where ruta_id = p_ruta and estado = 'pendiente' and id = any(p_paradas)) then
    raise exception 'El nuevo orden debe incluir exactamente las paradas pendientes de la ruta' using errcode = '22023';
  end if;
  select coalesce(max(orden), 0) into base from paradas where ruta_id = p_ruta and estado <> 'pendiente';
  update paradas pa set orden = base + x.n from unnest(p_paradas) with ordinality as x(id, n) where pa.id = x.id;
  update rutas set orden_fuente = p_fuente, orden_detalle = left(p_detalle, 300), distancia_m = p_distancia, duracion_s = p_duracion where id = p_ruta;
end $$;

create or replace function iniciar_ruta(p_ruta uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform exigir('planificar_rutas');
  update rutas set estado = 'en_reparto', iniciada_en = now() where id = p_ruta and estado = 'planificada';
  if not found then raise exception 'La ruta no está planificada' using errcode = '22023'; end if;
  if (select repartidor_id from rutas where id = p_ruta) is null then raise exception 'Asigna un repartidor antes de iniciar' using errcode = '22023'; end if;
end $$;

create or replace function cerrar_ruta(p_ruta uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform exigir('planificar_rutas');
  if exists (select 1 from paradas where ruta_id = p_ruta and estado = 'pendiente') then
    raise exception 'Hay paradas sin cerrar; ciérralas o retíralas antes' using errcode = '22023';
  end if;
  update rutas set estado = 'cerrada', cerrada_en = now() where id = p_ruta and estado in ('planificada', 'en_reparto');
  if not found then raise exception 'La ruta no se puede cerrar' using errcode = '22023'; end if;
end $$;

create or replace function asignar_repartidor_ruta(p_ruta uuid, p_repartidor uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform exigir('planificar_rutas');
  if p_repartidor is not null and not exists (select 1 from repartidores where id = p_repartidor and activo) then
    raise exception 'Repartidor no disponible' using errcode = '22023';
  end if;
  update rutas set repartidor_id = p_repartidor where id = p_ruta and estado in ('planificada', 'en_reparto');
  if not found then raise exception 'La ruta no admite cambios' using errcode = '22023'; end if;
end $$;

-- ---------------------------------------------------------------------
-- 8. Cierre de paradas (repartidor de la ruta, propietario o permiso corregir_entregas)
-- ---------------------------------------------------------------------
create or replace function cerrar_parada(
  p_parada uuid, p_resultado text, p_receptor text, p_motivo text, p_nueva_fecha date,
  p_observaciones text, p_pago_declarado bigint, p_idempotency uuid
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  pa paradas;
  r rutas;
  p pedidos_domicilio;
  previo intentos_entrega;
  v_rep uuid := mi_repartidor();
  es_admin boolean := tiene_permiso('corregir_entregas');
  v_fecha date;
  v_motivo text;
  v_intento uuid;
begin
  if p_idempotency is null then raise exception 'Falta la clave del cierre' using errcode = '22023'; end if;
  -- Reintento del mismo cierre (p. ej. tras perder la conexión): devuelve el resultado ya guardado.
  select * into previo from intentos_entrega where idempotency_key = p_idempotency;
  if found then
    if previo.parada_id <> p_parada then raise exception 'Clave de cierre ya usada' using errcode = '22023'; end if;
    return jsonb_build_object('ok', true, 'repetido', true, 'resultado', previo.resultado, 'nuevaFecha', previo.nueva_fecha);
  end if;

  select * into pa from paradas where id = p_parada for update;
  if not found then raise exception 'Parada no encontrada' using errcode = 'P0002'; end if;
  select * into r from rutas where id = pa.ruta_id;
  if not (es_admin or (v_rep is not null and r.repartidor_id = v_rep and r.estado = 'en_reparto')) then
    raise exception 'No autorizado' using errcode = '42501';
  end if;
  if pa.estado <> 'pendiente' then raise exception 'Esta parada ya fue cerrada' using errcode = '22023'; end if;
  select * into p from pedidos_domicilio where id = pa.pedido_id for update;
  if p.estado <> 'SOLICITADO' then raise exception 'El pedido está %', lower(p.estado) using errcode = '22023'; end if;

  if p_resultado = 'ENTREGADO' then
    if length(trim(coalesce(p_receptor, ''))) < 2 then raise exception 'Indica quién recibió' using errcode = '22023'; end if;
    insert into intentos_entrega (pedido_id, parada_id, ruta_id, fecha, resultado, receptor, observaciones, pago_declarado,
      repartidor_id, registrado_por, idempotency_key)
    values (p.id, pa.id, r.id, pa.fecha, 'ENTREGADO', left(trim(p_receptor), 120), left(p_observaciones, 500), p_pago_declarado,
      coalesce(r.repartidor_id, v_rep), auth.uid(), p_idempotency) returning id into v_intento;
    update paradas set estado = 'entregado', cerrada_en = now() where id = pa.id;
    update pedidos_domicilio set estado = 'ENTREGADO', entregado_en = now(), entregado_por = coalesce(r.repartidor_id, v_rep),
      recibido_por = left(trim(p_receptor), 120) where id = p.id;
    perform registrar_evento_pedido(p.id, 'ENTREGADO', jsonb_build_object('receptor', left(trim(p_receptor), 120), 'ruta', r.numero,
      'observaciones', left(p_observaciones, 300), 'pagoDeclarado', p_pago_declarado));
    return jsonb_build_object('ok', true, 'repetido', false, 'resultado', 'ENTREGADO');
  end if;

  if p_resultado not in ('NO_ENTREGADO', 'CAMBIO_DE_FECHA') then raise exception 'Resultado no válido' using errcode = '22023'; end if;
  if length(trim(coalesce(p_motivo, ''))) < 3 then raise exception 'Indica el motivo' using errcode = '22023'; end if;
  if p_resultado = 'NO_ENTREGADO' then
    -- Día operativo siguiente según el calendario del negocio (feriados y días sin reparto incluidos).
    v_fecha := siguiente_dia_operativo(greatest(pa.fecha, hoy_negocio()));
    if v_fecha is null then raise exception 'No hay días de reparto configurados próximamente' using errcode = '22023'; end if;
  else
    v_fecha := p_nueva_fecha;
    v_motivo := motivo_fecha_no_disponible(v_fecha, carga_pedido(p.id), false, p.id);
    if v_motivo is not null then raise exception '%', v_motivo using errcode = '22023'; end if;
  end if;

  insert into intentos_entrega (pedido_id, parada_id, ruta_id, fecha, resultado, motivo, observaciones, nueva_fecha,
    repartidor_id, registrado_por, idempotency_key)
  values (p.id, pa.id, r.id, pa.fecha, p_resultado, left(trim(p_motivo), 500), left(p_observaciones, 500), v_fecha,
    coalesce(r.repartidor_id, v_rep), auth.uid(), p_idempotency) returning id into v_intento;
  update paradas set estado = case when p_resultado = 'NO_ENTREGADO' then 'no_entregado' else 'cambio_fecha' end, cerrada_en = now() where id = pa.id;
  -- Vuelve a SOLICITADO para la nueva fecha, conservando la confirmación y el historial.
  update pedidos_domicilio set estado = 'SOLICITADO', fecha_programada = v_fecha where id = p.id;
  perform registrar_evento_pedido(p.id, p_resultado, jsonb_build_object('motivo', left(trim(p_motivo), 500), 'de', pa.fecha, 'a', v_fecha,
    'ruta', r.numero,
    'avisoCapacidad', case when p_resultado = 'NO_ENTREGADO' and motivo_fecha_no_disponible(v_fecha, carga_pedido(p.id), false, p.id) is not null
                           then motivo_fecha_no_disponible(v_fecha, carga_pedido(p.id), false, p.id) end));
  return jsonb_build_object('ok', true, 'repetido', false, 'resultado', p_resultado, 'nuevaFecha', v_fecha);
end $$;

-- Corrección de un cierre (solo propietario o permiso corregir_entregas). Queda auditada.
create or replace function revertir_cierre(p_intento uuid, p_motivo text) returns void
language plpgsql security definer set search_path = public as $$
declare
  i intentos_entrega;
  p pedidos_domicilio;
  r rutas;
begin
  perform exigir('corregir_entregas');
  if length(trim(coalesce(p_motivo, ''))) < 3 then raise exception 'Indica el motivo de la corrección' using errcode = '22023'; end if;
  select * into i from intentos_entrega where id = p_intento for update;
  if not found then raise exception 'Cierre no encontrado' using errcode = 'P0002'; end if;
  if i.revertido_en is not null then raise exception 'Este cierre ya fue corregido' using errcode = '22023'; end if;
  select * into p from pedidos_domicilio where id = i.pedido_id for update;
  select * into r from rutas where id = i.ruta_id;
  if exists (select 1 from intentos_entrega where pedido_id = i.pedido_id and registrado_en > i.registrado_en and revertido_en is null) then
    raise exception 'Hay cierres posteriores para este pedido; corrige primero el más reciente' using errcode = '22023';
  end if;
  if exists (select 1 from paradas where pedido_id = i.pedido_id and estado = 'pendiente') then
    raise exception 'El pedido ya está en otra ruta pendiente; retíralo antes de corregir' using errcode = '22023';
  end if;
  if p.estado = 'ANULADO' then raise exception 'El pedido está anulado' using errcode = '22023'; end if;
  update intentos_entrega set revertido_en = now(), revertido_por = auth.uid(), motivo_reversion = left(trim(p_motivo), 500) where id = i.id;
  -- La parada vuelve a quedar pendiente solo si la ruta sigue abierta; si no, el pedido queda por asignar.
  if r.estado in ('planificada', 'en_reparto') then
    update paradas set estado = 'pendiente', cerrada_en = null where id = i.parada_id;
  end if;
  update pedidos_domicilio set estado = 'SOLICITADO', fecha_programada = i.fecha, entregado_en = null, entregado_por = null, recibido_por = null
    where id = p.id;
  perform registrar_evento_pedido(p.id, 'cierre_revertido', jsonb_build_object('resultadoAnterior', i.resultado, 'motivo', left(trim(p_motivo), 500), 'ruta', r.numero));
end $$;

create or replace function vincular_repartidor(p_repartidor uuid, p_correo text) returns void
language plpgsql security definer set search_path = public, auth as $$
declare v uuid;
begin
  if not es_propietario() then raise exception 'No autorizado' using errcode = '42501'; end if;
  select id into v from auth.users where lower(email) = lower(trim(p_correo));
  if v is null then raise exception 'No hay una cuenta con ese correo. Pide al repartidor que se registre primero.'; end if;
  if exists (select 1 from propietarios where user_id = v) then raise exception 'Esa cuenta es del propietario'; end if;
  if exists (select 1 from miembros_empresa where user_id = v) then raise exception 'Esa cuenta pertenece a un cliente'; end if;
  update repartidores set user_id = v where id = p_repartidor;
  if not found then raise exception 'Repartidor no encontrado'; end if;
  insert into auditoria (actor, accion, entidad, entidad_id, detalle)
    values ('propietario:' || auth.uid(), 'vincular_repartidor', 'repartidores', p_repartidor::text, jsonb_build_object('user_id', v));
end $$;

-- ---------------------------------------------------------------------
-- 9. RLS
-- ---------------------------------------------------------------------
alter table autorizaciones            enable row level security;
alter table fechas_reparto_extra      enable row level security;
alter table configuracion_domicilio   enable row level security;
alter table pedidos_domicilio         enable row level security;
alter table lineas_pedido_domicilio   enable row level security;
alter table pedidos_tokens            enable row level security;
alter table comprobantes_pago         enable row level security;
alter table eventos_pedido            enable row level security;
alter table repartidores              enable row level security;
alter table vehiculos                 enable row level security;
alter table ejecuciones_planificacion enable row level security;
alter table rutas                     enable row level security;
alter table paradas                   enable row level security;
alter table intentos_entrega          enable row level security;
alter table procesos_secretos         enable row level security;

create policy aut_yo on autorizaciones for select using (user_id = auth.uid() or es_propietario());

-- Configuración pública de lectura (sin datos sensibles); escritura del propietario.
create policy fre_lectura on fechas_reparto_extra for select using (true);
create policy fre_prop on fechas_reparto_extra for all using (es_propietario()) with check (es_propietario());
create policy fse_prop on fechas_sin_entrega for all using (es_propietario()) with check (es_propietario());
create policy cdom_lectura on configuracion_domicilio for select using (true);
create policy cdom_prop on configuracion_domicilio for update using (es_propietario()) with check (es_propietario());
create policy prod_prop_upd on productos for update using (es_propietario()) with check (es_propietario());
create policy prod_prop_ins on productos for insert with check (es_propietario());
create policy cob_prop on cobertura_comunas for all using (es_propietario()) with check (es_propietario());

-- Pedidos: gestión por propietario/permisos; el repartidor solo ve los de sus rutas. Sin escrituras directas.
create or replace function pedidos_del_repartidor() returns setof uuid
language sql stable security definer set search_path = public as $$
  select pa.pedido_id from paradas pa join rutas r on r.id = pa.ruta_id where r.repartidor_id = mi_repartidor() and r.estado <> 'anulada';
$$;
create policy ped_gestion on pedidos_domicilio for select using (
  tiene_permiso('confirmar_pedidos') or tiene_permiso('revisar_pagos') or tiene_permiso('planificar_rutas'));
create policy ped_repartidor on pedidos_domicilio for select using (id in (select pedidos_del_repartidor()));
create policy lped_gestion on lineas_pedido_domicilio for select using (
  tiene_permiso('confirmar_pedidos') or tiene_permiso('revisar_pagos') or tiene_permiso('planificar_rutas'));
create policy lped_repartidor on lineas_pedido_domicilio for select using (pedido_id in (select pedidos_del_repartidor()));
create policy comp_gestion on comprobantes_pago for select using (tiene_permiso('revisar_pagos'));
create policy evp_gestion on eventos_pedido for select using (
  tiene_permiso('confirmar_pedidos') or tiene_permiso('revisar_pagos') or tiene_permiso('planificar_rutas'));

-- Flota
create policy rep_prop on repartidores for all using (es_propietario()) with check (es_propietario());
create policy rep_yo on repartidores for select using (user_id = auth.uid() or tiene_permiso('planificar_rutas'));
create policy veh_prop on vehiculos for all using (es_propietario()) with check (es_propietario());
create policy veh_lectura on vehiculos for select using (
  tiene_permiso('planificar_rutas') or id in (select vehiculo_id from rutas where repartidor_id = mi_repartidor()));

-- Reparto
create policy ej_gestion on ejecuciones_planificacion for select using (tiene_permiso('planificar_rutas'));
create policy rut_gestion on rutas for select using (tiene_permiso('planificar_rutas') or tiene_permiso('corregir_entregas'));
create policy rut_repartidor on rutas for select using (repartidor_id = mi_repartidor() and estado <> 'anulada');
create policy par_gestion on paradas for select using (tiene_permiso('planificar_rutas') or tiene_permiso('corregir_entregas'));
create policy par_repartidor on paradas for select using (ruta_id in (select id from rutas where repartidor_id = mi_repartidor() and estado <> 'anulada'));
create policy int_gestion on intentos_entrega for select using (tiene_permiso('planificar_rutas') or tiene_permiso('corregir_entregas'));
create policy int_repartidor on intentos_entrega for select using (ruta_id in (select id from rutas where repartidor_id = mi_repartidor()));

-- ---------------------------------------------------------------------
-- 10. Permisos de ejecución de funciones
-- ---------------------------------------------------------------------
-- Internas: solo se usan dentro de otras funciones (no se exponen por la API)
revoke execute on function carga_programada(date, uuid), carga_pedido(uuid), motivo_fecha_no_disponible(date, numeric, boolean, uuid),
  actor_actual(), _planificar_reparto(date, text) from public, anon, authenticated;
-- Públicas (formulario sin cuenta)
grant execute on function fechas_disponibles(int), cotizar_pedido_domicilio(jsonb, text), crear_pedido_domicilio(jsonb),
  consultar_pedido_publico(text, text), subir_comprobante(text, text, text, text, text, bigint),
  ejecutar_planificacion_programada(text, date), primera_fecha_entrega(timestamptz), es_dia_operativo(date),
  siguiente_dia_operativo(date), hoy_negocio(), hay_datos_transferencia() to anon, authenticated;
-- Gestión: solo usuarios autenticados (cada función verifica el permiso)
revoke execute on function confirmar_pedido_telefono(uuid, text), revisar_comprobante(uuid, boolean, bigint, text),
  registrar_pago(uuid, bigint, text, text), actualizar_ubicacion(uuid, numeric, numeric, text, text),
  actualizar_notas_pedido(uuid, text), anular_pedido(uuid, text), reprogramar_pedido(uuid, date, text),
  planificar_reparto(date), pedidos_sin_asignar(date), crear_ruta(date, uuid), agregar_a_ruta(uuid, uuid),
  mover_parada(uuid, uuid), retirar_parada(uuid, text), reordenar_ruta(uuid, uuid[], text, text, int, int),
  iniciar_ruta(uuid), cerrar_ruta(uuid), asignar_repartidor_ruta(uuid, uuid),
  cerrar_parada(uuid, text, text, text, date, text, bigint, uuid), revertir_cierre(uuid, text), vincular_repartidor(uuid, text)
  from public, anon;
grant execute on function confirmar_pedido_telefono(uuid, text), revisar_comprobante(uuid, boolean, bigint, text),
  registrar_pago(uuid, bigint, text, text), actualizar_ubicacion(uuid, numeric, numeric, text, text),
  actualizar_notas_pedido(uuid, text), anular_pedido(uuid, text), reprogramar_pedido(uuid, date, text),
  planificar_reparto(date), pedidos_sin_asignar(date), crear_ruta(date, uuid), agregar_a_ruta(uuid, uuid),
  mover_parada(uuid, uuid), retirar_parada(uuid, text), reordenar_ruta(uuid, uuid[], text, text, int, int),
  iniciar_ruta(uuid), cerrar_ruta(uuid), asignar_repartidor_ruta(uuid, uuid),
  cerrar_parada(uuid, text, text, text, date, text, bigint, uuid), revertir_cierre(uuid, text), vincular_repartidor(uuid, text)
  to authenticated;
