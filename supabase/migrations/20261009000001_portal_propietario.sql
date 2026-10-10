-- =====================================================================
-- Etapa 3 · Portal privado del propietario, directorio de clientes y
-- cotizaciones formales con revisiones.
--
-- Principios:
-- * El rol de propietario SOLO se asigna desde SQL con asignar_propietario()
--   (rol postgres / service_role). Ningún usuario puede dárselo a sí mismo.
-- * Directorio, cotizaciones, historial y solicitudes: acceso exclusivo del
--   propietario mediante RLS. Los clientes registrados solo ven su empresa y
--   sus propias solicitudes; los visitantes no ven nada.
-- * Una cotización emitida es inmutable. Corregirla crea una revisión nueva
--   con el mismo folio y número de revisión siguiente.
-- * La base aún no tenía datos productivos: la tabla `cotizaciones` de la
--   Etapa 1 se reemplaza por el modelo de cotización formal.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 0. RUT chileno en SQL (mismo algoritmo que src/lib/chile/rut.ts)
-- ---------------------------------------------------------------------
create or replace function rut_compacto(t text) returns text
language sql immutable parallel safe as $$
  select upper(regexp_replace(coalesce(t, ''), '[^0-9kK]', '', 'g'));
$$;

create or replace function rut_valido(t text) returns boolean
language plpgsql immutable parallel safe as $$
declare
  c text := rut_compacto(t);
  cuerpo text;
  suma int := 0;
  factor int := 2;
  r int;
begin
  if length(c) < 2 then return false; end if;
  cuerpo := left(c, length(c) - 1);
  if cuerpo !~ '^\d{1,8}$' then return false; end if;
  for i in reverse length(cuerpo)..1 loop
    suma := suma + substr(cuerpo, i, 1)::int * factor;
    factor := case when factor = 7 then 2 else factor + 1 end;
  end loop;
  r := 11 - (suma % 11);
  return right(c, 1) = case r when 11 then '0' when 10 then 'K' else r::text end;
end $$;

-- 77.169.576-0 => 77169576-0 (null si no es válido)
create or replace function rut_normalizado(t text) returns text
language sql immutable parallel safe as $$
  select case when rut_valido(t)
    then (left(rut_compacto(t), length(rut_compacto(t)) - 1)::bigint)::text || '-' || right(rut_compacto(t), 1)
  end;
$$;

-- ---------------------------------------------------------------------
-- 1. Propietario
-- ---------------------------------------------------------------------
create table propietarios (
  user_id     uuid primary key references auth.users(id) on delete cascade,
  nombre      text not null,
  asignado_en timestamptz not null default now()
);
alter table propietarios enable row level security;
-- Cada usuario solo puede ver si él mismo es propietario. No hay políticas
-- de inserción, edición ni borrado: nadie puede escribir desde la API.
create policy prop_yo on propietarios for select using (user_id = auth.uid());

create or replace function es_propietario() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from propietarios where user_id = auth.uid());
$$;

-- Uso (editor SQL de Supabase, como administrador):
--   select asignar_propietario('correo-de-mauricio@...', 'Mauricio Ríos');
create or replace function asignar_propietario(p_correo text, p_nombre text) returns uuid
language plpgsql security definer set search_path = public, auth as $$
declare v_id uuid;
begin
  select id into v_id from auth.users where lower(email) = lower(trim(p_correo));
  if v_id is null then
    raise exception 'No existe un usuario con el correo %. Créalo primero en Authentication › Users.', p_correo;
  end if;
  insert into propietarios (user_id, nombre) values (v_id, p_nombre)
    on conflict (user_id) do update set nombre = excluded.nombre;
  insert into auditoria (actor, accion, entidad, entidad_id, detalle)
    values ('sistema', 'asignar_propietario', 'propietarios', v_id::text, jsonb_build_object('nombre', p_nombre));
  return v_id;
end $$;

create or replace function quitar_propietario(p_correo text) returns void
language plpgsql security definer set search_path = public, auth as $$
declare v_id uuid;
begin
  select id into v_id from auth.users where lower(email) = lower(trim(p_correo));
  delete from propietarios where user_id = v_id;
  insert into auditoria (actor, accion, entidad, entidad_id) values ('sistema', 'quitar_propietario', 'propietarios', v_id::text);
end $$;

-- Solo administradores de la base (postgres / service_role) pueden ejecutarlas.
revoke execute on function asignar_propietario(text, text) from public, anon, authenticated;
revoke execute on function quitar_propietario(text) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 2. Directorio: clientes enrolados y contactos no enrolados
--    Una fila de `empresas` = un destinatario (empresa o persona).
--    Enrolado = tiene al menos una cuenta en miembros_empresa.
-- ---------------------------------------------------------------------
create or replace function set_actor() returns trigger language plpgsql as $$
begin new.actualizado_por := auth.uid(); return new; end $$;

alter table empresas alter column rut drop not null;
alter table empresas alter column razon_social drop not null;
alter table empresas
  add column tipo            text not null default 'empresa' check (tipo in ('empresa', 'persona')),
  add column nombre_contacto text check (length(nombre_contacto) <= 120),
  add column correo          text check (correo is null or correo ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  add column telefono        text check (length(telefono) <= 30),
  add column direccion       text check (length(direccion) <= 200),
  add column comuna          text check (length(comuna) <= 60),
  add column canal_origen    text not null default 'web' check (canal_origen in ('whatsapp', 'correo', 'telefono', 'web')),
  add column creado_por      uuid references auth.users(id) default auth.uid(),
  add column actualizado_por uuid references auth.users(id),
  add column rut_compacto    text generated always as (rut_compacto(rut)) stored;
alter table empresas
  add constraint empresas_rut_valido check (rut is null or (rut_valido(rut) and rut = rut_normalizado(rut))),
  add constraint empresas_identificacion check (
    coalesce(nullif(trim(razon_social), ''), nullif(trim(nombre_contacto), '')) is not null),
  add constraint empresas_largos check (length(razon_social) <= 160 and length(giro) <= 160);
create index empresas_rut_compacto on empresas (rut_compacto);
create trigger empresas_actor before update on empresas for each row execute function set_actor();

-- Texto comparable: sin tildes ni mayúsculas, independiente de la configuración regional de la base.
create or replace function texto_busqueda(t text) returns text
language sql immutable parallel safe as $$
  select lower(translate(coalesce(t, ''), 'ÁÉÍÓÚÜÑáéíóúüñ', 'AEIOUUNaeiouun'));
$$;

-- Búsqueda por nombre, razón social o RUT (con o sin puntos y guion).
-- SECURITY INVOKER: respeta RLS (el propietario ve todo, nadie más ve el directorio).
create or replace function buscar_directorio(q text, limite int default 30)
returns table (
  id uuid, tipo text, razon_social text, nombre_fantasia text, nombre_contacto text, rut text,
  correo text, telefono text, comuna text, canal_origen text, enrolado boolean, actualizado_en timestamptz
)
language sql stable security invoker set search_path = public as $$
  with t as (
    select trim(coalesce(q, '')) as q,
           rut_compacto(q) as rc,
           texto_busqueda(trim(coalesce(q, ''))) as qn
  ), patron as (
    select '%' || replace(replace(replace(qn, '\', '\\'), '%', '\%'), '_', '\_') || '%' as p from t
  )
  select e.id, e.tipo, e.razon_social, e.nombre_fantasia, e.nombre_contacto, e.rut,
         e.correo, e.telefono, e.comuna, e.canal_origen,
         exists (select 1 from miembros_empresa m where m.empresa_id = e.id) as enrolado,
         e.actualizado_en
  from empresas e, t, patron
  where t.q = ''
     or (t.q ~ '^[0-9.\s-]+[0-9kK]?$' and length(t.rc) >= 3 and e.rut_compacto like t.rc || '%')
     or texto_busqueda(concat_ws(' ', e.razon_social, e.nombre_fantasia, e.nombre_contacto)) like patron.p
  order by e.actualizado_en desc
  limit least(greatest(coalesce(limite, 30), 1), 100);
$$;

-- ---------------------------------------------------------------------
-- 3. Registro web de clientes y vínculo con contactos previos
-- ---------------------------------------------------------------------
create table solicitudes_vinculo (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  empresa_id  uuid not null references empresas(id) on delete cascade,
  datos       jsonb not null check (pg_column_size(datos) < 4000),
  estado      text not null default 'pendiente' check (estado in ('pendiente', 'aprobada', 'rechazada')),
  resuelta_por uuid references auth.users(id),
  resuelta_en timestamptz,
  creado_en   timestamptz not null default now(),
  unique (user_id, empresa_id)
);

/*
  Lo llama un cliente autenticado al completar sus datos en /cuenta.
  - Si el RUT no existe: crea la empresa (canal web) y lo deja como titular.
  - Si el RUT ya existe (p. ej. un contacto que Mauricio registró por WhatsApp):
    NO lo vincula automáticamente (evita que alguien se apropie del historial de
    otra empresa). Crea una solicitud de vínculo que Mauricio aprueba en el portal.
*/
create or replace function registrar_cliente_web(p jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_rut text := rut_normalizado(p ->> 'rut');
  v_tipo text := coalesce(p ->> 'tipo', 'empresa');
  v_existente uuid;
  v_nueva uuid;
begin
  if v_uid is null then raise exception 'Debes iniciar sesión' using errcode = '28000'; end if;
  if exists (select 1 from miembros_empresa where user_id = v_uid) then
    raise exception 'Tu cuenta ya tiene una empresa asociada' using errcode = '23505';
  end if;
  if v_rut is null then raise exception 'RUT inválido' using errcode = '22023'; end if;
  if v_tipo not in ('empresa', 'persona') then raise exception 'Tipo inválido' using errcode = '22023'; end if;
  if coalesce(nullif(trim(p ->> 'razon_social'), ''), nullif(trim(p ->> 'nombre_contacto'), '')) is null then
    raise exception 'Indica la razón social o tu nombre' using errcode = '22023';
  end if;

  select id into v_existente from empresas where rut = v_rut;
  if v_existente is not null then
    insert into solicitudes_vinculo (user_id, empresa_id, datos)
      values (v_uid, v_existente, p - 'rut' || jsonb_build_object('rut', v_rut))
      on conflict (user_id, empresa_id) do nothing;
    return 'vinculo_pendiente';
  end if;

  insert into empresas (tipo, rut, razon_social, nombre_contacto, giro, correo, telefono, direccion, comuna, canal_origen, creado_por)
  values (
    v_tipo, v_rut,
    nullif(trim(p ->> 'razon_social'), ''),
    nullif(trim(p ->> 'nombre_contacto'), ''),
    nullif(trim(p ->> 'giro'), ''),
    nullif(lower(trim(p ->> 'correo')), ''),
    nullif(trim(p ->> 'telefono'), ''),
    nullif(trim(p ->> 'direccion'), ''),
    nullif(trim(p ->> 'comuna'), ''),
    'web', v_uid)
  returning id into v_nueva;
  insert into miembros_empresa (empresa_id, user_id, rol) values (v_nueva, v_uid, 'titular');
  return 'registrada';
end $$;
revoke execute on function registrar_cliente_web(jsonb) from public, anon;
grant execute on function registrar_cliente_web(jsonb) to authenticated;

-- Mauricio aprueba o rechaza un vínculo pendiente.
create or replace function resolver_vinculo(p_id uuid, p_aprobar boolean) returns void
language plpgsql security definer set search_path = public as $$
declare s solicitudes_vinculo;
begin
  if not es_propietario() then raise exception 'No autorizado' using errcode = '42501'; end if;
  select * into s from solicitudes_vinculo where id = p_id and estado = 'pendiente' for update;
  if not found then raise exception 'La solicitud no existe o ya fue resuelta'; end if;
  update solicitudes_vinculo set estado = case when p_aprobar then 'aprobada' else 'rechazada' end,
    resuelta_por = auth.uid(), resuelta_en = now() where id = p_id;
  if p_aprobar then
    insert into miembros_empresa (empresa_id, user_id, rol) values (s.empresa_id, s.user_id, 'titular')
      on conflict do nothing;
  end if;
  insert into auditoria (actor, accion, entidad, entidad_id, detalle)
    values ('propietario:' || auth.uid(), case when p_aprobar then 'aprobar_vinculo' else 'rechazar_vinculo' end,
            'empresas', s.empresa_id::text, jsonb_build_object('user_id', s.user_id));
end $$;

-- Mauricio vincula a un contacto existente la cuenta web registrada con un correo.
create or replace function vincular_cuenta(p_empresa uuid, p_correo text) returns void
language plpgsql security definer set search_path = public, auth as $$
declare v_uid uuid;
begin
  if not es_propietario() then raise exception 'No autorizado' using errcode = '42501'; end if;
  select id into v_uid from auth.users where lower(email) = lower(trim(p_correo));
  if v_uid is null then raise exception 'No hay una cuenta web registrada con ese correo'; end if;
  if exists (select 1 from propietarios where user_id = v_uid) then
    raise exception 'Esa cuenta es de un propietario';
  end if;
  if exists (select 1 from miembros_empresa where user_id = v_uid and empresa_id <> p_empresa) then
    raise exception 'Esa cuenta ya está vinculada a otro cliente';
  end if;
  insert into miembros_empresa (empresa_id, user_id, rol) values (p_empresa, v_uid, 'titular') on conflict do nothing;
  insert into auditoria (actor, accion, entidad, entidad_id, detalle)
    values ('propietario:' || auth.uid(), 'vincular_cuenta', 'empresas', p_empresa::text, jsonb_build_object('user_id', v_uid));
end $$;

-- ---------------------------------------------------------------------
-- 4. Solicitudes de cotización formal desde la web (clientes con sesión)
-- ---------------------------------------------------------------------
create table solicitudes_cotizacion (
  id           uuid primary key default gen_random_uuid(),
  empresa_id   uuid not null references empresas(id),
  user_id      uuid not null references auth.users(id) default auth.uid(),
  datos        jsonb not null check (jsonb_typeof(datos) = 'object' and pg_column_size(datos) < 8000),
  comentario   text check (length(comentario) <= 1000),
  estado       text not null default 'pendiente' check (estado in ('pendiente', 'en_proceso', 'atendida', 'descartada')),
  cotizacion_id uuid,
  creado_en    timestamptz not null default now()
);
create index on solicitudes_cotizacion (empresa_id);

-- ---------------------------------------------------------------------
-- 5. Cotizaciones formales
-- ---------------------------------------------------------------------
drop table if exists lineas_cotizacion;
alter table pedidos drop constraint if exists pedidos_cotizacion_id_fkey;
drop table cotizaciones cascade;

create table cotizaciones (
  id             uuid primary key default gen_random_uuid(),
  folio          text,                         -- se asigna al emitir: COT-2026-000001
  revision       int not null default 1 check (revision >= 1),
  revision_de    uuid references cotizaciones(id),
  estado         text not null default 'borrador'
                 check (estado in ('borrador', 'emitida', 'enviada', 'aceptada', 'rechazada', 'vencida', 'reemplazada')),
  empresa_id     uuid not null references empresas(id),
  solicitud_id   uuid references solicitudes_cotizacion(id),
  conversacion_id uuid references conversaciones(id),
  -- Datos editables del borrador (validados por el servidor)
  borrador       jsonb not null default '{}'::jsonb
                 check (jsonb_typeof(borrador) = 'object' and pg_column_size(borrador) < 32000),
  -- Montos calculados por el servidor con el motor de precios
  subtotal_neto  bigint,
  descuento_neto bigint,
  despacho_neto  bigint,
  neto_afecto    bigint,
  tasa_iva       numeric(5,4),
  iva            bigint,
  total          bigint,
  fecha_emision  date,
  valida_hasta   date,
  -- Copia inmutable de emisor, destinatario, líneas, precios y condiciones al emitir
  snapshot       jsonb,
  creado_por     uuid references auth.users(id) default auth.uid(),
  creado_en      timestamptz not null default now(),
  actualizado_por uuid references auth.users(id),
  actualizado_en timestamptz not null default now(),
  emitida_por    uuid references auth.users(id),
  emitida_en     timestamptz,
  enviada_en     timestamptz,
  respondida_en  timestamptz,
  unique (folio, revision),
  check (estado = 'borrador' or (folio is not null and snapshot is not null and fecha_emision is not null
         and valida_hasta is not null and total is not null and emitida_en is not null)),
  check (total is null or total = neto_afecto + iva),
  check (neto_afecto is null or neto_afecto = subtotal_neto - descuento_neto + despacho_neto),
  check (revision = 1 or revision_de is not null)
);
create unique index cotizacion_vigente_por_folio on cotizaciones (folio) where estado in ('emitida', 'enviada', 'aceptada');
create unique index cotizacion_borrador_por_folio on cotizaciones (folio) where estado = 'borrador' and folio is not null;
create index on cotizaciones (empresa_id, creado_en desc);
create index on cotizaciones (estado);

alter table pedidos add constraint pedidos_cotizacion_id_fkey foreign key (cotizacion_id) references cotizaciones(id);
alter table solicitudes_cotizacion add constraint solicitudes_cotizacion_fk foreign key (cotizacion_id) references cotizaciones(id);

create table eventos_cotizacion (
  id            bigint generated always as identity primary key,
  cotizacion_id uuid not null references cotizaciones(id),
  tipo          text not null check (tipo in (
                  'creada', 'editada', 'emitida', 'estado_cambiado', 'revision_creada',
                  'pdf_previsualizado', 'pdf_descargado', 'pdf_compartido', 'whatsapp_abierto',
                  'correo_enviado', 'correo_fallido', 'envio_confirmado')),
  actor         uuid references auth.users(id) default auth.uid(),
  detalle       jsonb not null default '{}'::jsonb check (pg_column_size(detalle) < 4000),
  creado_en     timestamptz not null default now()
);
create index on eventos_cotizacion (cotizacion_id, id);
create trigger eventos_cotizacion_inmutables before update or delete on eventos_cotizacion
  for each row execute function auditoria_inmutable();

-- Al crear: siempre borrador, sin datos de emisión; autor = usuario actual.
create or replace function cotizaciones_antes_insertar() returns trigger language plpgsql as $$
begin
  if new.estado <> 'borrador' then raise exception 'Una cotización nueva debe ser un borrador'; end if;
  new.snapshot := null; new.fecha_emision := null; new.valida_hasta := null;
  new.emitida_por := null; new.emitida_en := null; new.enviada_en := null; new.respondida_en := null;
  new.creado_por := auth.uid(); new.creado_en := now();
  new.actualizado_por := auth.uid(); new.actualizado_en := now();
  return new;
end $$;
create trigger cotizaciones_ins before insert on cotizaciones for each row execute function cotizaciones_antes_insertar();

-- Inmutabilidad y transiciones de estado válidas.
create or replace function cotizaciones_proteger() returns trigger language plpgsql as $$
begin
  if old.estado = 'borrador' then
    if new.estado = 'emitida' then
      if coalesce(current_setting('rios.emitiendo', true), '') <> 'si' then
        raise exception 'Para emitir usa emitir_cotizacion()';
      end if;
    elsif new.estado <> 'borrador' then
      raise exception 'Un borrador solo puede pasar a emitida';
    end if;
    if new.folio is distinct from old.folio and coalesce(current_setting('rios.emitiendo', true), '') <> 'si' then
      raise exception 'El folio lo asigna el sistema';
    end if;
    if new.empresa_id is distinct from old.empresa_id or new.revision is distinct from old.revision
       or new.revision_de is distinct from old.revision_de then
      raise exception 'No se puede cambiar destinatario ni revisión de un borrador; crea uno nuevo';
    end if;
  else
    if new.folio is distinct from old.folio or new.revision is distinct from old.revision
       or new.revision_de is distinct from old.revision_de or new.empresa_id is distinct from old.empresa_id
       or new.borrador is distinct from old.borrador or new.snapshot is distinct from old.snapshot
       or new.subtotal_neto is distinct from old.subtotal_neto or new.descuento_neto is distinct from old.descuento_neto
       or new.despacho_neto is distinct from old.despacho_neto or new.neto_afecto is distinct from old.neto_afecto
       or new.tasa_iva is distinct from old.tasa_iva or new.iva is distinct from old.iva or new.total is distinct from old.total
       or new.fecha_emision is distinct from old.fecha_emision or new.valida_hasta is distinct from old.valida_hasta
       or new.emitida_por is distinct from old.emitida_por or new.emitida_en is distinct from old.emitida_en
       or new.creado_por is distinct from old.creado_por or new.creado_en is distinct from old.creado_en then
      raise exception 'Una cotización emitida no se puede modificar. Crea una revisión para corregirla.';
    end if;
    if new.estado <> old.estado and not (
         (old.estado = 'emitida'  and new.estado in ('enviada', 'aceptada', 'rechazada', 'vencida', 'reemplazada'))
      or (old.estado = 'enviada'  and new.estado in ('aceptada', 'rechazada', 'vencida', 'reemplazada'))
      or (old.estado = 'vencida'  and new.estado = 'reemplazada')
      or (old.estado = 'rechazada' and new.estado = 'reemplazada')
    ) then
      raise exception 'Cambio de estado no permitido: % → %', old.estado, new.estado;
    end if;
  end if;
  new.actualizado_por := auth.uid();
  new.actualizado_en := now();
  return new;
end $$;
create trigger cotizaciones_upd before update on cotizaciones for each row execute function cotizaciones_proteger();

create or replace function cotizaciones_no_borrar() returns trigger language plpgsql as $$
begin raise exception 'Las cotizaciones no se borran; quedan en el historial'; end $$;
create trigger cotizaciones_del before delete on cotizaciones for each row execute function cotizaciones_no_borrar();

-- Historial automático de creación, edición y cambios de estado.
create or replace function cotizaciones_historial() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    insert into eventos_cotizacion (cotizacion_id, tipo, detalle)
      values (new.id, 'creada', jsonb_build_object('revision', new.revision, 'folio', new.folio));
  elsif new.estado = 'borrador' and old.estado = 'borrador' and new.borrador is distinct from old.borrador then
    insert into eventos_cotizacion (cotizacion_id, tipo) values (new.id, 'editada');
  elsif new.estado <> old.estado and new.estado <> 'emitida' then
    insert into eventos_cotizacion (cotizacion_id, tipo, detalle)
      values (new.id, 'estado_cambiado', jsonb_build_object('de', old.estado, 'a', new.estado));
  end if;
  return null;
end $$;
create trigger cotizaciones_hist after insert or update on cotizaciones for each row execute function cotizaciones_historial();

-- Emisión atómica: asigna folio, guarda la copia inmutable y reemplaza la revisión anterior.
create or replace function emitir_cotizacion(
  p_id uuid, p_snapshot jsonb, p_totales jsonb, p_fecha_emision date, p_valida_hasta date
) returns cotizaciones
language plpgsql security invoker set search_path = public as $$
declare
  c cotizaciones;
  v_folio text;
begin
  if not es_propietario() then raise exception 'No autorizado' using errcode = '42501'; end if;
  select * into c from cotizaciones where id = p_id for update;
  if not found then raise exception 'Cotización no encontrada' using errcode = 'P0002'; end if;
  if c.estado <> 'borrador' then raise exception 'Solo se puede emitir un borrador'; end if;
  if jsonb_typeof(p_snapshot) <> 'object' or jsonb_typeof(p_totales) <> 'object' then
    raise exception 'Datos de emisión inválidos';
  end if;

  v_folio := coalesce(c.folio, siguiente_folio_cotizacion());
  perform set_config('rios.emitiendo', 'si', true);
  if c.revision_de is not null then
    update cotizaciones set estado = 'reemplazada'
      where folio = v_folio and id <> c.id and estado in ('emitida', 'enviada', 'vencida', 'rechazada');
  end if;
  update cotizaciones set
    folio = v_folio, estado = 'emitida',
    snapshot = p_snapshot || jsonb_build_object('folio', v_folio, 'revision', c.revision),
    subtotal_neto = (p_totales ->> 'subtotalNeto')::bigint,
    descuento_neto = (p_totales ->> 'descuentoNeto')::bigint,
    despacho_neto = (p_totales ->> 'despachoNeto')::bigint,
    neto_afecto = (p_totales ->> 'netoAfecto')::bigint,
    tasa_iva = (p_totales ->> 'tasaIva')::numeric,
    iva = (p_totales ->> 'iva')::bigint,
    total = (p_totales ->> 'total')::bigint,
    fecha_emision = p_fecha_emision, valida_hasta = p_valida_hasta,
    emitida_por = auth.uid(), emitida_en = now()
  where id = c.id
  returning * into c;
  perform set_config('rios.emitiendo', '', true);

  insert into eventos_cotizacion (cotizacion_id, tipo, detalle)
    values (c.id, 'emitida', jsonb_build_object('folio', c.folio, 'revision', c.revision, 'total', c.total));
  return c;
end $$;

-- Revisión: copia el contenido de una cotización emitida a un nuevo borrador con el mismo folio.
create or replace function crear_revision(p_id uuid) returns cotizaciones
language plpgsql security invoker set search_path = public as $$
declare
  c cotizaciones;
  n cotizaciones;
begin
  if not es_propietario() then raise exception 'No autorizado' using errcode = '42501'; end if;
  select * into c from cotizaciones where id = p_id for update;
  if not found then raise exception 'Cotización no encontrada' using errcode = 'P0002'; end if;
  if c.estado not in ('emitida', 'enviada', 'vencida', 'rechazada') then
    raise exception 'Solo se puede corregir una cotización emitida, enviada, vencida o rechazada';
  end if;
  if exists (select 1 from cotizaciones where folio = c.folio and estado = 'borrador') then
    raise exception 'Ya existe una revisión en borrador para el folio %', c.folio;
  end if;
  if exists (select 1 from cotizaciones where folio = c.folio and revision > c.revision) then
    raise exception 'Solo se puede corregir la última revisión del folio %', c.folio;
  end if;
  insert into cotizaciones (folio, revision, revision_de, empresa_id, solicitud_id, borrador)
    values (c.folio, c.revision + 1, c.id, c.empresa_id, c.solicitud_id, c.borrador)
    returning * into n;
  insert into eventos_cotizacion (cotizacion_id, tipo, detalle)
    values (c.id, 'revision_creada', jsonb_build_object('nueva_revision', n.revision, 'id', n.id));
  return n;
end $$;

-- Cambios de estado manuales (envío confirmado, aceptada, rechazada).
create or replace function cambiar_estado_cotizacion(p_id uuid, p_estado text, p_detalle jsonb default '{}'::jsonb)
returns cotizaciones
language plpgsql security invoker set search_path = public as $$
declare c cotizaciones;
begin
  if not es_propietario() then raise exception 'No autorizado' using errcode = '42501'; end if;
  if p_estado not in ('enviada', 'aceptada', 'rechazada') then raise exception 'Estado no permitido'; end if;
  if p_estado = 'enviada' and (
       coalesce(p_detalle ->> 'confirmado', '') <> 'true'
       or coalesce(p_detalle ->> 'canal', '') not in ('whatsapp', 'correo', 'presencial', 'otro')) then
    raise exception 'Para marcar como enviada indica el canal y confirma el envío';
  end if;
  update cotizaciones set estado = p_estado,
    enviada_en = case when p_estado = 'enviada' then now() else enviada_en end,
    respondida_en = case when p_estado in ('aceptada', 'rechazada') then now() else respondida_en end
  where id = p_id returning * into c;
  if not found then raise exception 'Cotización no encontrada' using errcode = 'P0002'; end if;
  if p_estado = 'enviada' then
    insert into eventos_cotizacion (cotizacion_id, tipo, detalle) values (c.id, 'envio_confirmado', p_detalle);
  end if;
  return c;
end $$;

-- Marca como vencidas las cotizaciones cuya vigencia terminó (hora de Chile).
create or replace function marcar_cotizaciones_vencidas() returns int
language plpgsql security invoker set search_path = public as $$
declare n int;
begin
  if not es_propietario() then raise exception 'No autorizado' using errcode = '42501'; end if;
  update cotizaciones set estado = 'vencida'
    where estado in ('emitida', 'enviada') and valida_hasta < (now() at time zone 'America/Santiago')::date;
  get diagnostics n = row_count;
  return n;
end $$;

-- ---------------------------------------------------------------------
-- 6. Datos de la cotización configurables (solo propietario)
--    Separados de `configuracion` porque esa tabla es de lectura pública.
-- ---------------------------------------------------------------------
create table configuracion_cotizacion (
  id                     smallint primary key default 1 check (id = 1),
  condiciones_generales  text check (length(condiciones_generales) <= 2000),
  observaciones_defecto  text check (length(observaciones_defecto) <= 1000),
  banco                  text check (length(banco) <= 80),
  tipo_cuenta            text check (length(tipo_cuenta) <= 40),
  numero_cuenta          text check (length(numero_cuenta) <= 40),
  titular_cuenta         text check (length(titular_cuenta) <= 120),
  rut_titular            text check (rut_titular is null or (rut_valido(rut_titular) and rut_titular = rut_normalizado(rut_titular))),
  correo_pagos           text check (correo_pagos is null or correo_pagos ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  actualizado_por        uuid references auth.users(id),
  actualizado_en         timestamptz not null default now()
);
insert into configuracion_cotizacion (id) values (1);
create trigger conf_cot_actor before update on configuracion_cotizacion for each row execute function set_actor();
create trigger conf_cot_upd before update on configuracion_cotizacion for each row execute function set_actualizado();

-- ---------------------------------------------------------------------
-- 7. RLS
-- ---------------------------------------------------------------------
alter table solicitudes_vinculo      enable row level security;
alter table solicitudes_cotizacion   enable row level security;
alter table cotizaciones             enable row level security;
alter table eventos_cotizacion       enable row level security;
alter table configuracion_cotizacion enable row level security;

-- Directorio y datos de clientes: el propietario ve y edita todo.
create policy emp_prop   on empresas         for all using (es_propietario()) with check (es_propietario());
create policy cont_prop  on contactos        for all using (es_propietario()) with check (es_propietario());
create policy dir_prop   on direcciones      for all using (es_propietario()) with check (es_propietario());
create policy notas_prop on notas_empresa    for all using (es_propietario()) with check (es_propietario());
create policy miem_prop  on miembros_empresa for select using (es_propietario());
create policy prod_prop  on productos        for select using (es_propietario());
create policy aud_prop   on auditoria        for select using (es_propietario());
create policy cfg_prop   on configuracion    for update using (es_propietario()) with check (es_propietario());

-- Vínculos: el cliente ve los suyos; el propietario, todos (se resuelven con resolver_vinculo()).
create policy vin_cliente on solicitudes_vinculo for select using (user_id = auth.uid());
create policy vin_prop    on solicitudes_vinculo for select using (es_propietario());

-- Solicitudes de cotización: el cliente crea y ve solo las suyas, de su empresa.
create policy solc_cliente_ins on solicitudes_cotizacion for insert with check (
  user_id = auth.uid() and empresa_id in (select mis_empresas()) and estado = 'pendiente' and cotizacion_id is null);
create policy solc_cliente_sel on solicitudes_cotizacion for select using (user_id = auth.uid());
create policy solc_prop on solicitudes_cotizacion for all using (es_propietario()) with check (es_propietario());

-- Cotizaciones e historial: SOLO el propietario. Sin acceso de clientes ni visitantes.
create policy cot_prop_sel on cotizaciones for select using (es_propietario());
create policy cot_prop_ins on cotizaciones for insert with check (es_propietario() and estado = 'borrador');
create policy cot_prop_upd on cotizaciones for update using (es_propietario()) with check (es_propietario());
create policy evc_prop_sel on eventos_cotizacion for select using (es_propietario());
create policy evc_prop_ins on eventos_cotizacion for insert with check (es_propietario() and actor = auth.uid());

create policy confcot_prop on configuracion_cotizacion for all using (es_propietario()) with check (es_propietario());

-- Las funciones de gestión solo tienen sentido para usuarios autenticados.
revoke execute on function emitir_cotizacion(uuid, jsonb, jsonb, date, date) from public, anon;
revoke execute on function crear_revision(uuid) from public, anon;
revoke execute on function cambiar_estado_cotizacion(uuid, text, jsonb) from public, anon;
revoke execute on function marcar_cotizaciones_vencidas() from public, anon;
revoke execute on function resolver_vinculo(uuid, boolean) from public, anon;
revoke execute on function vincular_cuenta(uuid, text) from public, anon;
revoke execute on function buscar_directorio(text, int) from public, anon;
grant execute on function emitir_cotizacion(uuid, jsonb, jsonb, date, date), crear_revision(uuid),
  cambiar_estado_cotizacion(uuid, text, jsonb), marcar_cotizaciones_vencidas(), resolver_vinculo(uuid, boolean),
  vincular_cuenta(uuid, text), buscar_directorio(text, int) to authenticated;
