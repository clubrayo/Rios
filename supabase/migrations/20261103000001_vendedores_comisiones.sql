-- =====================================================================
-- Etapa 5 · Vendedores y comisiones
--
-- * Rol `vendedor`: cuentas individuales habilitadas SOLO por el propietario
--   (portal o editor SQL). Registrarse o declarar un nombre no otorga el rol.
-- * Atribución: el vendedor se toma de la sesión al crear el pedido (nunca del
--   cuerpo de la solicitud) y no se puede cambiar después.
-- * Comisión: una por pedido (índice único). Se calcula en la base y guarda la
--   tasa, la base y el monto. Estimada al cargar; ganada cuando el pedido está
--   ENTREGADO y pagado en su totalidad; anulada si el pedido se anula. Cada cambio
--   (incluidas las reversas) queda en un historial inmutable.
-- * Separación por RLS: cada vendedor lee solo sus pedidos y comisiones;
--   el propietario lee todo.
--
-- Migración INCREMENTAL: no borra ni modifica pedidos existentes (quedan sin
-- vendedor y sin comisión).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Vendedores
-- ---------------------------------------------------------------------
create table vendedores (
  id             uuid primary key default gen_random_uuid(),
  -- Cuenta de Supabase Auth vinculada (null mientras la persona no tenga cuenta confirmada).
  user_id        uuid unique references auth.users(id) on delete set null,
  correo         text not null unique check (correo = lower(trim(correo)) and correo ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' and length(correo) <= 254),
  nombre         text not null check (length(trim(nombre)) between 2 and 120),
  activo         boolean not null default true,
  creado_en      timestamptz not null default now(),
  vinculado_en   timestamptz,
  actualizado_en timestamptz not null default now()
);
create trigger vendedores_upd before update on vendedores for each row execute function set_actualizado();

create or replace function mi_vendedor() returns uuid
language sql stable security definer set search_path = public as $$
  select id from vendedores where user_id = auth.uid() and activo and auth.uid() is not null;
$$;

create or replace function es_vendedor() returns boolean
language sql stable security definer set search_path = public as $$
  select mi_vendedor() is not null;
$$;

-- El historial de pedidos distingue las acciones de un vendedor.
create or replace function actor_actual() returns text
language sql stable security definer set search_path = public as $$
  select case
    when auth.uid() is null then 'sistema'
    when es_propietario() then 'propietario'
    when exists (select 1 from repartidores where user_id = auth.uid() and activo) then 'repartidor'
    when exists (select 1 from vendedores where user_id = auth.uid() and activo) then 'vendedor'
    when exists (select 1 from autorizaciones where user_id = auth.uid()) then 'operador'
    else 'cliente' end;
$$;

do $$
declare r record;
begin
  for r in select conname from pg_constraint
           where conrelid = 'eventos_pedido'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%actor_tipo%'
  loop
    execute format('alter table eventos_pedido drop constraint %I', r.conname);
  end loop;
end $$;
alter table eventos_pedido add constraint eventos_pedido_actor_tipo
  check (actor_tipo in ('cliente', 'propietario', 'operador', 'repartidor', 'vendedor', 'sistema'));

-- Solo el propietario (desde el portal) o un administrador de la base (editor SQL).
-- Desde la API, `anon` no puede ejecutarlas y un usuario autenticado debe ser propietario.
create or replace function _exigir_propietario_o_admin() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is not null and not es_propietario() then
    raise exception 'No autorizado' using errcode = '42501';
  end if;
end $$;
revoke execute on function _exigir_propietario_o_admin() from public, anon, authenticated;

/*
  Vincula la ficha del vendedor con la cuenta de Supabase Auth que tiene su correo.
  Solo si la cuenta existe y confirmó el correo. Nunca crea cuentas ni contraseñas.
*/
create or replace function vincular_vendedor(p_vendedor uuid) returns jsonb
language plpgsql security definer set search_path = public, auth as $$
declare
  v vendedores;
  u record;
begin
  perform _exigir_propietario_o_admin();
  select * into v from vendedores where id = p_vendedor for update;
  if not found then raise exception 'Vendedor no encontrado' using errcode = 'P0002'; end if;
  select id, email_confirmed_at into u from auth.users where lower(email) = v.correo;
  if u.id is null then
    return jsonb_build_object('id', v.id, 'vinculado', v.user_id is not null,
      'mensaje', 'Aún no existe una cuenta con ese correo. Pide a la persona que se registre en el sitio con ese mismo correo y confírmelo; luego vuelve a vincular.');
  end if;
  if u.email_confirmed_at is null then
    return jsonb_build_object('id', v.id, 'vinculado', false,
      'mensaje', 'La cuenta existe pero aún no confirma su correo. Cuando lo confirme, vuelve a vincular.');
  end if;
  if exists (select 1 from propietarios where user_id = u.id) then raise exception 'Esa cuenta es del propietario' using errcode = '22023'; end if;
  if exists (select 1 from repartidores where user_id = u.id) then raise exception 'Esa cuenta está vinculada a un repartidor' using errcode = '22023'; end if;
  if v.user_id = u.id then
    return jsonb_build_object('id', v.id, 'vinculado', true, 'mensaje', 'La cuenta ya estaba vinculada.');
  end if;
  update vendedores set user_id = u.id, vinculado_en = now() where id = v.id;
  insert into auditoria (actor, accion, entidad, entidad_id, detalle)
    values (coalesce('propietario:' || auth.uid(), 'sistema'), 'vincular_vendedor', 'vendedores', v.id::text, jsonb_build_object('user_id', u.id, 'correo', v.correo));
  return jsonb_build_object('id', v.id, 'vinculado', true, 'mensaje', 'Cuenta vinculada. Ya puede ingresar como vendedor.');
end $$;

/*
  Habilita (o reactiva) a un vendedor por su correo. Si la cuenta ya existe y está
  confirmada, la vincula; si no, la ficha queda pendiente. Repetirla no duplica nada.
  Uso en el editor SQL:  select habilitar_vendedor('correo@ejemplo.cl', 'Nombre Apellido');
*/
create or replace function habilitar_vendedor(p_correo text, p_nombre text) returns jsonb
language plpgsql security definer set search_path = public, auth as $$
declare
  v_correo text := lower(trim(coalesce(p_correo, '')));
  v_id uuid;
begin
  perform _exigir_propietario_o_admin();
  if v_correo !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Correo no válido' using errcode = '22023'; end if;
  if length(trim(coalesce(p_nombre, ''))) < 2 then raise exception 'Indica el nombre del vendedor' using errcode = '22023'; end if;
  insert into vendedores (correo, nombre) values (v_correo, trim(p_nombre))
    on conflict (correo) do update set nombre = excluded.nombre, activo = true
    returning id into v_id;
  insert into auditoria (actor, accion, entidad, entidad_id, detalle)
    values (coalesce('propietario:' || auth.uid(), 'sistema'), 'habilitar_vendedor', 'vendedores', v_id::text, jsonb_build_object('correo', v_correo, 'nombre', trim(p_nombre)));
  return vincular_vendedor(v_id);
end $$;

-- Desactivar no borra nada: el vendedor pierde el acceso y sus pedidos y comisiones se conservan.
create or replace function cambiar_estado_vendedor(p_vendedor uuid, p_activo boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _exigir_propietario_o_admin();
  update vendedores set activo = p_activo where id = p_vendedor;
  if not found then raise exception 'Vendedor no encontrado' using errcode = 'P0002'; end if;
  insert into auditoria (actor, accion, entidad, entidad_id, detalle)
    values (coalesce('propietario:' || auth.uid(), 'sistema'), case when p_activo then 'activar_vendedor' else 'desactivar_vendedor' end,
            'vendedores', p_vendedor::text, '{}'::jsonb);
end $$;

-- ---------------------------------------------------------------------
-- 2. Atribución de pedidos
-- ---------------------------------------------------------------------
alter table pedidos_domicilio
  add column origen      text not null default 'web' check (origen in ('web', 'vendedor', 'propietario')),
  add column vendedor_id uuid references vendedores(id),
  add column creado_por  uuid references auth.users(id),
  add constraint pedidos_dom_atribucion check ((origen = 'vendedor') = (vendedor_id is not null));
create index on pedidos_domicilio (vendedor_id, creado_en) where vendedor_id is not null;

-- La atribución es inmutable: nadie (tampoco desde funciones) la cambia después de crear el pedido.
create or replace function proteger_atribucion_pedido() returns trigger
language plpgsql as $$
begin
  if new.vendedor_id is distinct from old.vendedor_id or new.origen is distinct from old.origen or new.creado_por is distinct from old.creado_por then
    raise exception 'La atribución del pedido no se puede cambiar' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger pedidos_dom_atribucion before update on pedidos_domicilio
  for each row execute function proteger_atribucion_pedido();

-- ---------------------------------------------------------------------
-- 3. Comisiones
-- ---------------------------------------------------------------------
create table configuracion_comisiones (
  id              smallint primary key default 1 check (id = 1),
  tasa            numeric(5,4) not null check (tasa >= 0 and tasa <= 1),
  -- neto_total: todo lo que paga el cliente antes del IVA (productos + envases + despacho)
  -- neto_productos: solo productos, sin IVA, sin envases ni despacho
  -- total: total con IVA
  base            text not null check (base in ('neto_total', 'neto_productos', 'total')),
  base_confirmada boolean not null default false,
  nota            text check (length(nota) <= 500),
  actualizado_por uuid references auth.users(id),
  actualizado_en  timestamptz not null default now()
);
create trigger conf_com_actor before update on configuracion_comisiones for each row execute function set_actor();
create trigger conf_com_upd before update on configuracion_comisiones for each row execute function set_actualizado();
insert into configuracion_comisiones (id, tasa, base, base_confirmada, nota) values
  (1, 0.20, 'neto_total', true,
   'Decisión del 03-11-2026: 20 % sobre el total sin IVA (productos, envases y despacho, antes del IVA). Se aplica a los pedidos ingresados por el vendedor.');

create table comisiones (
  id               uuid primary key default gen_random_uuid(),
  pedido_id        uuid not null unique references pedidos_domicilio(id),
  vendedor_id      uuid not null references vendedores(id),
  tasa             numeric(5,4) not null check (tasa >= 0 and tasa <= 1),
  base_tipo        text not null check (base_tipo in ('neto_total', 'neto_productos', 'total')),
  base_monto       bigint not null check (base_monto >= 0),
  monto            bigint not null check (monto >= 0),
  estado           text not null default 'estimada' check (estado in ('estimada', 'ganada', 'anulada')),
  pedido_creado_en timestamptz not null,
  ganada_en        timestamptz,
  anulada_en       timestamptz,
  creado_en        timestamptz not null default now(),
  actualizado_en   timestamptz not null default now(),
  check (monto = round(base_monto * tasa)),
  check ((estado = 'ganada') = (ganada_en is not null)),
  check ((estado = 'anulada') = (anulada_en is not null))
);
create index on comisiones (vendedor_id, pedido_creado_en);
create trigger comisiones_upd before update on comisiones for each row execute function set_actualizado();

-- La tasa, la base y el monto quedan fijos desde que se crea la comisión.
create or replace function proteger_comision() returns trigger
language plpgsql as $$
begin
  if new.pedido_id <> old.pedido_id or new.vendedor_id <> old.vendedor_id or new.tasa <> old.tasa
     or new.base_tipo <> old.base_tipo or new.base_monto <> old.base_monto or new.monto <> old.monto
     or new.pedido_creado_en <> old.pedido_creado_en then
    raise exception 'El cálculo de una comisión no se puede modificar' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger comisiones_proteger before update on comisiones for each row execute function proteger_comision();
create trigger comisiones_no_borrar before delete on comisiones for each row execute function auditoria_inmutable();

-- Historial inmutable. `efecto_ganada` es el cambio en la comisión ganada:
-- +monto al ganarse, -monto en una reversa, 0 en los demás movimientos.
create table movimientos_comision (
  id              bigint generated always as identity primary key,
  comision_id     uuid not null references comisiones(id),
  tipo            text not null check (tipo in ('estimada', 'ganada', 'reversa', 'anulada', 'reactivada')),
  estado_anterior text,
  estado_nuevo    text not null,
  efecto_ganada   bigint not null default 0,
  motivo          text not null check (length(motivo) <= 300),
  detalle         jsonb not null default '{}'::jsonb,
  actor           uuid references auth.users(id) default auth.uid(),
  creado_en       timestamptz not null default now()
);
create index on movimientos_comision (comision_id, id);
create trigger movimientos_comision_inmutables before update or delete on movimientos_comision
  for each row execute function auditoria_inmutable();

create or replace function base_comision(p pedidos_domicilio, p_tipo text) returns bigint
language sql immutable as $$
  select case p_tipo
    when 'neto_total' then p.neto
    when 'neto_productos' then p.subtotal_neto
    when 'total' then p.total end;
$$;

-- Al crear un pedido con vendedor: comisión estimada (una sola por pedido).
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
      values (v_id, 'estimada', null, 'estimada', 'Pedido ingresado por el vendedor',
              jsonb_build_object('tasa', cfg.tasa, 'base', cfg.base, 'baseMonto', v_base, 'monto', round(v_base * cfg.tasa)));
  end if;
  return new;
end $$;
create trigger pedidos_dom_comision_ins after insert on pedidos_domicilio
  for each row execute function crear_comision_pedido();

/*
  Mantiene el estado de la comisión según el pedido. Solo actúa cuando el estado
  debe cambiar, así que repetir una operación, reprogramar o volver a planificar no
  duplica nada. Regla inicial (a revisar con Mauricio):
    ganada  = pedido ENTREGADO y monto pagado >= total
    anulada = pedido ANULADO
  Si una entrega o un pago se corrige, la comisión vuelve a estimada con una reversa.
*/
create or replace function sincronizar_comision_pedido() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  c comisiones;
  cumple boolean := new.estado = 'ENTREGADO' and new.monto_pagado >= new.total;
  ctx jsonb := jsonb_build_object('estadoPedido', new.estado, 'montoPagado', new.monto_pagado, 'total', new.total);
begin
  if new.vendedor_id is null then return new; end if;
  select * into c from comisiones where pedido_id = new.id for update;
  if not found then return new; end if;

  -- 1) Ya no cumple (o se anuló) y estaba ganada: reversa registrada.
  if c.estado = 'ganada' and (not cumple or new.estado = 'ANULADO') then
    update comisiones set estado = 'estimada', ganada_en = null where id = c.id;
    insert into movimientos_comision (comision_id, tipo, estado_anterior, estado_nuevo, efecto_ganada, motivo, detalle)
      values (c.id, 'reversa', 'ganada', 'estimada', -c.monto,
              case when new.estado = 'ANULADO' then 'Pedido anulado'
                   when new.estado <> 'ENTREGADO' then 'Entrega corregida: el pedido ya no figura entregado'
                   else 'El pago registrado ya no cubre el total' end, ctx);
    c.estado := 'estimada';
  end if;

  -- 2) Anulación.
  if new.estado = 'ANULADO' then
    if c.estado <> 'anulada' then
      update comisiones set estado = 'anulada', anulada_en = now() where id = c.id;
      insert into movimientos_comision (comision_id, tipo, estado_anterior, estado_nuevo, motivo, detalle)
        values (c.id, 'anulada', c.estado, 'anulada', left('Pedido anulado: ' || coalesce(new.motivo_anulacion, ''), 300), ctx);
    end if;
    return new;
  end if;

  -- 3) Un pedido que deja de estar anulado (corrección administrativa).
  if c.estado = 'anulada' then
    update comisiones set estado = 'estimada', anulada_en = null where id = c.id;
    insert into movimientos_comision (comision_id, tipo, estado_anterior, estado_nuevo, motivo, detalle)
      values (c.id, 'reactivada', 'anulada', 'estimada', 'El pedido dejó de estar anulado', ctx);
    c.estado := 'estimada';
  end if;

  -- 4) Cumple la condición: ganada (una sola vez mientras siga cumpliéndola).
  if cumple and c.estado = 'estimada' then
    update comisiones set estado = 'ganada', ganada_en = now() where id = c.id;
    insert into movimientos_comision (comision_id, tipo, estado_anterior, estado_nuevo, efecto_ganada, motivo, detalle)
      values (c.id, 'ganada', 'estimada', 'ganada', c.monto, 'Pedido entregado y pagado en su totalidad', ctx);
  end if;
  return new;
end $$;
create trigger pedidos_dom_comision_upd after update of estado, monto_pagado, total on pedidos_domicilio
  for each row execute function sincronizar_comision_pedido();

revoke execute on function crear_comision_pedido(), sincronizar_comision_pedido(), proteger_atribucion_pedido(), proteger_comision()
  from public, anon, authenticated;

-- Configuración de la comisión (solo propietario). Aplica a pedidos NUEVOS: los ya
-- cargados conservan la tasa y la base con que se calcularon.
create or replace function configurar_comisiones(p_tasa numeric, p_base text, p_base_confirmada boolean, p_nota text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _exigir_propietario_o_admin();
  if p_tasa is null or p_tasa < 0 or p_tasa > 1 then raise exception 'Tasa no válida' using errcode = '22023'; end if;
  if p_base not in ('neto_total', 'neto_productos', 'total') then raise exception 'Base no válida' using errcode = '22023'; end if;
  update configuracion_comisiones set tasa = p_tasa, base = p_base, base_confirmada = coalesce(p_base_confirmada, false),
    nota = nullif(left(trim(coalesce(p_nota, '')), 500), '') where id = 1;
  insert into auditoria (actor, accion, entidad, entidad_id, detalle)
    values (coalesce('propietario:' || auth.uid(), 'sistema'), 'configurar_comisiones', 'configuracion_comisiones', '1',
            jsonb_build_object('tasa', p_tasa, 'base', p_base, 'baseConfirmada', p_base_confirmada));
end $$;

-- ---------------------------------------------------------------------
-- 4. Creación de pedidos: una sola implementación para web, vendedor y propietario
-- ---------------------------------------------------------------------
create or replace function _crear_pedido_domicilio(p jsonb, p_vendedor uuid, p_origen text) returns jsonb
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
  if p_origen not in ('web', 'vendedor', 'propietario') or ((p_origen = 'vendedor') <> (p_vendedor is not null)) then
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
    if existente.vendedor_id is distinct from p_vendedor then raise exception 'Clave de envío ya usada' using errcode = '22023'; end if;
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
    origen, vendedor_id, creado_por)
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
    p_origen, p_vendedor, auth.uid())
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
            jsonb_build_object('total', (cot ->> 'total')::bigint, 'fecha', v_fecha, 'medioPago', v_medio, 'origen', p_origen)
              || case when p_vendedor is not null then jsonb_build_object('vendedor', (select nombre from vendedores where id = p_vendedor)) else '{}'::jsonb end,
            auth.uid(), case p_origen when 'vendedor' then 'vendedor' when 'propietario' then 'propietario' else 'cliente' end);

  return jsonb_build_object('ok', true, 'repetido', false, 'numero', v_numero, 'token', v_token, 'total', (cot ->> 'total')::bigint,
    'fechaProgramada', v_fecha, 'medioPago', v_medio);
exception
  when unique_violation then
    select * into existente from pedidos_domicilio where idempotency_key = v_key;
    if found and existente.vendedor_id is not distinct from p_vendedor then
      return jsonb_build_object('ok', true, 'repetido', true, 'numero', existente.numero, 'total', existente.total,
        'fechaProgramada', existente.fecha_programada, 'medioPago', existente.medio_pago);
    end if;
    raise;
end $$;
revoke execute on function _crear_pedido_domicilio(jsonb, uuid, text) from public, anon, authenticated;

-- Formulario público (y propietario con sesión): nunca genera comisión.
create or replace function crear_pedido_domicilio(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
begin
  return _crear_pedido_domicilio(p, null, case when auth.uid() is not null and es_propietario() then 'propietario' else 'web' end);
end $$;

-- Portal del vendedor: el vendedor sale de la sesión; cualquier dato de vendedor en `p` se ignora.
create or replace function crear_pedido_vendedor(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare v uuid := mi_vendedor();
begin
  if v is null then raise exception 'No autorizado' using errcode = '42501'; end if;
  return _crear_pedido_domicilio(p, v, 'vendedor');
end $$;

-- ---------------------------------------------------------------------
-- 5. RLS
-- ---------------------------------------------------------------------
alter table vendedores               enable row level security;
alter table configuracion_comisiones enable row level security;
alter table comisiones               enable row level security;
alter table movimientos_comision     enable row level security;

-- Sin políticas de escritura: todo cambio pasa por las funciones anteriores.
create policy ven_yo   on vendedores for select using (user_id = auth.uid());
create policy ven_prop on vendedores for select using (es_propietario());

create policy ccom_lectura on configuracion_comisiones for select using (es_propietario() or es_vendedor());

create or replace function pedidos_del_vendedor() returns setof uuid
language sql stable security definer set search_path = public as $$
  select id from pedidos_domicilio where vendedor_id = mi_vendedor();
$$;

create policy ped_vendedor  on pedidos_domicilio       for select using (vendedor_id is not null and vendedor_id = mi_vendedor());
create policy lped_vendedor on lineas_pedido_domicilio for select using (pedido_id in (select pedidos_del_vendedor()));

create policy com_vendedor on comisiones for select using (vendedor_id = mi_vendedor());
create policy com_prop     on comisiones for select using (es_propietario());
create policy mcom_vendedor on movimientos_comision for select using (
  comision_id in (select id from comisiones where vendedor_id = mi_vendedor()));
create policy mcom_prop     on movimientos_comision for select using (es_propietario());

-- ---------------------------------------------------------------------
-- 6. Permisos de ejecución
-- ---------------------------------------------------------------------
revoke execute on function habilitar_vendedor(text, text), vincular_vendedor(uuid), cambiar_estado_vendedor(uuid, boolean),
  configurar_comisiones(numeric, text, boolean, text), crear_pedido_vendedor(jsonb)
  from public, anon;
-- mi_vendedor(), es_vendedor() y pedidos_del_vendedor() se usan dentro de políticas RLS:
-- deben poder ejecutarse con cualquier rol (para quien no es vendedor devuelven nada).
grant execute on function habilitar_vendedor(text, text), vincular_vendedor(uuid), cambiar_estado_vendedor(uuid, boolean),
  configurar_comisiones(numeric, text, boolean, text), crear_pedido_vendedor(jsonb), mi_vendedor(), es_vendedor()
  to authenticated;
grant execute on function crear_pedido_domicilio(jsonb) to anon, authenticated;
