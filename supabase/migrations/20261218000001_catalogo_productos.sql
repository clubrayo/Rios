-- Etapa 5.4: administración de productos (Portal › Productos).
-- Amplía el catálogo existente (tabla productos); no crea uno paralelo.
-- Incremental: no modifica migraciones aplicadas ni reescribe pedidos, cotizaciones o comisiones.
-- Únicos cambios de datos existentes: se crean las 3 categorías actuales y los productos existentes
-- quedan disponibles para empresas (como funcionaban hasta ahora).

-- =====================================================================
-- 1. Categorías administrables (antes un tipo fijo: bidon, dispensador, accesorio)
-- =====================================================================
create table categorias_producto (
  codigo                text primary key check (codigo ~ '^[a-z0-9_]{2,30}$'),
  nombre                text not null check (length(trim(nombre)) between 2 and 60),
  cuenta_minimo_bidones boolean not null default false,
  activa                boolean not null default true,
  orden                 int not null default 0 check (orden between 0 and 10000),
  creado_en             timestamptz not null default now(),
  actualizado_en        timestamptz not null default now()
);
comment on column categorias_producto.cuenta_minimo_bidones is
  'Las unidades de esta categoría suman para el pedido mínimo de bidones (domicilio y empresas).';
create trigger categorias_producto_upd before update on categorias_producto for each row execute function set_actualizado();
insert into categorias_producto (codigo, nombre, cuenta_minimo_bidones, orden) values
  ('bidon', 'Bidones', true, 10), ('dispensador', 'Dispensadores', false, 20), ('accesorio', 'Accesorios', false, 30);

alter table productos alter column categoria type text using categoria::text;
alter table productos add constraint productos_categoria_fk foreign key (categoria) references categorias_producto(codigo);
alter table tramos_descuento alter column categoria type text using categoria::text;
alter table tramos_descuento add constraint tramos_categoria_fk foreign key (categoria) references categorias_producto(codigo);

-- =====================================================================
-- 2. Productos: canal empresas, presentación, código estable
-- =====================================================================
alter table productos
  add column venta_empresas boolean not null default false,
  add column presentacion   text check (presentacion is null or length(presentacion) <= 60),
  add column creado_en      timestamptz not null default now(),
  add column clave_creacion uuid unique,
  add constraint productos_sku_formato check (sku ~ '^[A-Z0-9][A-Z0-9-]{1,29}$') not valid,
  add constraint productos_nombre_largo check (length(trim(nombre)) between 2 and 120) not valid,
  add constraint productos_descripcion_largo check (descripcion is null or length(descripcion) <= 500) not valid,
  add constraint productos_precio_max check (coalesce(precio_neto, 0) <= 10000000 and coalesce(precio_domicilio, 0) <= 10000000
    and coalesce(precio_envase_neto, 0) <= 10000000 and coalesce(precio_envase_domicilio, 0) <= 10000000) not valid,
  add constraint productos_envase_retornable check (retornable or (precio_envase_neto is null and precio_envase_domicilio is null)) not valid;
-- Hasta ahora todo producto activo se ofrecía a empresas: se conserva. Los productos NUEVOS parten sin canal.
update productos set venta_empresas = true where not venta_empresas;
alter table productos alter column venta_domicilio set default false;
-- El id público es el SKU en minúsculas: no puede haber dos que solo difieran en mayúsculas.
create unique index productos_sku_minusculas on productos (lower(sku));
comment on column productos.venta_empresas is 'Disponible en cotizaciones de empresas (cotizador público y cotizaciones de Mauricio). Precio: precio_neto + IVA.';
comment on column productos.venta_domicilio is 'Disponible en pedidos a domicilio (web, vendedores, Mauricio). Precio: precio_domicilio, IVA incluido.';
comment on column productos.presentacion is 'Presentación o capacidad (p. ej. "20 L"). Se copia en cada línea de pedido.';

-- El código (SKU) y el identificador no cambian: los pedidos y cotizaciones guardan el SKU.
create or replace function proteger_codigo_producto() returns trigger
language plpgsql as $$
begin
  if new.sku is distinct from old.sku or new.id is distinct from old.id then
    raise exception 'El código de un producto no se puede cambiar' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger productos_codigo before update on productos for each row execute function proteger_codigo_producto();

-- Un producto usado en pedidos o cotizaciones no se borra: se deshabilita (conserva el historial).
create or replace function proteger_borrado_producto() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from lineas_pedido_domicilio where lower(sku) = lower(old.sku))
     or exists (select 1 from lineas_pedido where producto_id = old.id)
     or exists (select 1 from cotizaciones c
                where exists (select 1 from jsonb_array_elements(coalesce(c.borrador -> 'lineas', '[]'::jsonb)) l where lower(l ->> 'productoId') = lower(old.sku))
                   or exists (select 1 from jsonb_array_elements(coalesce(c.snapshot -> 'lineas', '[]'::jsonb)) l where lower(l ->> 'sku') = lower(old.sku))) then
    raise exception 'El producto % se usa en pedidos o cotizaciones: deshabilítalo en vez de eliminarlo', old.sku using errcode = '42501';
  end if;
  return old;
end $$;
create trigger productos_no_borrar before delete on productos for each row execute function proteger_borrado_producto();

-- =====================================================================
-- 3. Historial de cambios de precio (todos los precios, con valor anterior y usuario)
--    historial_precios (precio neto) se mantiene como estaba.
-- =====================================================================
create table cambios_precio_producto (
  id              bigint generated always as identity primary key,
  producto_id     uuid not null references productos(id),
  campo           text not null check (campo in ('precio_neto', 'precio_domicilio', 'precio_envase_neto', 'precio_envase_domicilio', 'es_precio_demo')),
  valor_anterior  bigint,
  valor_nuevo     bigint,
  cambiado_en     timestamptz not null default now(),
  cambiado_por    uuid default auth.uid()
);
create index on cambios_precio_producto (producto_id, cambiado_en desc);
create trigger cambios_precio_inmutables before update or delete on cambios_precio_producto
  for each row execute function auditoria_inmutable();

create or replace function registrar_cambios_precio() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  campo text;
  ant bigint;
  nue bigint;
begin
  foreach campo in array array['precio_neto', 'precio_domicilio', 'precio_envase_neto', 'precio_envase_domicilio', 'es_precio_demo'] loop
    nue := case campo when 'es_precio_demo' then (case when new.es_precio_demo then 1 else 0 end)
                      else (to_jsonb(new) ->> campo)::bigint end;
    ant := case when tg_op = 'INSERT' then null
                when campo = 'es_precio_demo' then (case when old.es_precio_demo then 1 else 0 end)
                else (to_jsonb(old) ->> campo)::bigint end;
    if tg_op = 'INSERT' and (nue is null or campo = 'es_precio_demo') then continue; end if;
    if tg_op = 'UPDATE' and ant is not distinct from nue then continue; end if;
    insert into cambios_precio_producto (producto_id, campo, valor_anterior, valor_nuevo) values (new.id, campo, ant, nue);
  end loop;
  return null;
end $$;
create trigger productos_cambios_precio after insert or update on productos for each row execute function registrar_cambios_precio();

-- =====================================================================
-- 4. Copia de la presentación en cada línea de pedido (el nombre y los precios ya se copiaban)
-- =====================================================================
alter table lineas_pedido_domicilio add column presentacion text;
create or replace function copiar_presentacion_linea() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.presentacion is null then
    select presentacion into new.presentacion from productos where lower(sku) = lower(new.sku);
  end if;
  return new;
end $$;
create trigger lineas_pedido_dom_presentacion before insert on lineas_pedido_domicilio
  for each row execute function copiar_presentacion_linea();

-- =====================================================================
-- 5. Permisos: solo el propietario modifica el catálogo, y solo mediante las funciones de abajo
-- =====================================================================
drop policy if exists prod_admin on productos;
drop policy if exists prod_prop_upd on productos;
drop policy if exists prod_prop_ins on productos;
drop policy if exists prod_lectura on productos;
revoke insert, update, delete, truncate on productos, categorias_producto, cambios_precio_producto from anon, authenticated;
-- Lectura pública: solo productos habilitados y publicados en algún canal. El propietario ve todo (prod_prop).
create policy prod_lectura on productos for select using ((activo and (venta_domicilio or venta_empresas)) or es_staff());

alter table categorias_producto enable row level security;
create policy cat_lectura on categorias_producto for select using (true);
alter table cambios_precio_producto enable row level security;
create policy cpp_prop on cambios_precio_producto for select using (es_propietario());
create policy hp_prop on historial_precios for select using (es_propietario());

-- =====================================================================
-- 6. Funciones de administración (propietario)
-- =====================================================================
create or replace function _exigir_propietario_catalogo() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not es_propietario() then raise exception 'No autorizado' using errcode = '42501'; end if;
end $$;

-- Valida los datos de un producto (formato del formulario: camelCase). Devuelve la fila resultante sin guardarla.
create or replace function _producto_desde_json(p jsonb, base productos) returns productos
language plpgsql stable security definer set search_path = public as $$
declare
  r productos := base;
  v_num numeric;
  campo text;
begin
  if jsonb_typeof(p) is distinct from 'object' then raise exception 'Datos del producto no válidos' using errcode = '22023'; end if;
  r.nombre := trim(coalesce(p ->> 'nombre', ''));
  if length(r.nombre) not between 2 and 120 then raise exception 'El nombre debe tener entre 2 y 120 caracteres' using errcode = '22023'; end if;
  r.descripcion := nullif(trim(coalesce(p ->> 'descripcion', '')), '');
  if length(coalesce(r.descripcion, '')) > 500 then raise exception 'La descripción admite hasta 500 caracteres' using errcode = '22023'; end if;
  r.presentacion := nullif(trim(coalesce(p ->> 'presentacion', '')), '');
  if length(coalesce(r.presentacion, '')) > 60 then raise exception 'La presentación admite hasta 60 caracteres' using errcode = '22023'; end if;
  r.categoria := p ->> 'categoria';
  if not exists (select 1 from categorias_producto where codigo = r.categoria and (activa or codigo = base.categoria)) then
    raise exception 'Categoría no válida' using errcode = '22023';
  end if;
  foreach campo in array array['ventaEmpresas', 'ventaDomicilio', 'esPrecioDemo', 'retornable', 'controlaStock'] loop
    if jsonb_typeof(p -> campo) is distinct from 'boolean' then raise exception 'Falta indicar %', campo using errcode = '22023'; end if;
  end loop;
  r.venta_empresas := (p ->> 'ventaEmpresas')::boolean;
  r.venta_domicilio := (p ->> 'ventaDomicilio')::boolean;
  r.es_precio_demo := (p ->> 'esPrecioDemo')::boolean;
  r.retornable := (p ->> 'retornable')::boolean;
  r.controla_stock := (p ->> 'controlaStock')::boolean;
  -- Precios: enteros en pesos, 0 a 10.000.000, o vacíos (null).
  foreach campo in array array['precioNeto', 'precioDomicilio', 'precioEnvaseNeto', 'precioEnvaseDomicilio'] loop
    if jsonb_typeof(p -> campo) not in ('number', 'null') and p ? campo then raise exception 'Precio no válido' using errcode = '22023'; end if;
    v_num := (p ->> campo)::numeric;
    if v_num is not null and (v_num < 0 or v_num > 10000000 or v_num <> floor(v_num)) then
      raise exception 'Los precios deben ser montos enteros entre $0 y $10.000.000' using errcode = '22023';
    end if;
  end loop;
  r.precio_neto := (p ->> 'precioNeto')::bigint;
  r.precio_domicilio := (p ->> 'precioDomicilio')::bigint;
  r.precio_envase_neto := case when r.retornable then (p ->> 'precioEnvaseNeto')::bigint end;
  r.precio_envase_domicilio := case when r.retornable then (p ->> 'precioEnvaseDomicilio')::bigint end;
  if not r.retornable and ((p ->> 'precioEnvaseNeto') is not null or (p ->> 'precioEnvaseDomicilio') is not null) then
    raise exception 'Solo los productos retornables tienen precio de envase' using errcode = '22023';
  end if;
  if r.venta_empresas and r.precio_neto is null then
    raise exception 'Para ofrecerlo a empresas indica el precio neto' using errcode = '22023';
  end if;
  v_num := (p ->> 'unidadesCarga')::numeric;
  if v_num is null or v_num <= 0 or v_num > 100 or v_num <> round(v_num, 2) then
    raise exception 'Las unidades de carga deben ser mayores que 0 y hasta 100 (dos decimales)' using errcode = '22023';
  end if;
  r.unidades_carga := v_num;
  v_num := coalesce((p ->> 'stockDisponible')::numeric, 0);
  if v_num < 0 or v_num > 1000000 or v_num <> floor(v_num) then raise exception 'El stock debe ser un entero entre 0 y 1.000.000' using errcode = '22023'; end if;
  r.stock_disponible := v_num::int;
  v_num := coalesce((p ->> 'orden')::numeric, base.orden, 0);
  if v_num < 0 or v_num > 10000 or v_num <> floor(v_num) then raise exception 'Orden no válido' using errcode = '22023'; end if;
  r.orden := v_num::int;
  return r;
exception when invalid_text_representation or numeric_value_out_of_range then
  raise exception 'Algún valor numérico no es válido' using errcode = '22023';
end $$;

create or replace function _auditar_catalogo(p_accion text, p_entidad text, p_id text, p_detalle jsonb) returns void
language sql security definer set search_path = public as $$
  insert into auditoria (actor, accion, entidad, entidad_id, detalle) values ('propietario:' || auth.uid(), p_accion, p_entidad, p_id, p_detalle);
$$;

-- Crear. p_clave hace idempotente el reintento del mismo formulario.
create or replace function crear_producto(p jsonb, p_clave uuid) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  r productos;
  v_sku text;
begin
  perform _exigir_propietario_catalogo();
  if p_clave is null then raise exception 'Falta la clave del envío' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtext('crear_producto:' || p_clave::text));
  select * into r from productos where clave_creacion = p_clave;
  if found then return jsonb_build_object('ok', true, 'repetido', true, 'producto', to_jsonb(r)); end if;
  v_sku := upper(trim(coalesce(p ->> 'sku', '')));
  if v_sku !~ '^[A-Z0-9][A-Z0-9-]{1,29}$' then
    raise exception 'El código debe tener de 2 a 30 caracteres: letras, números y guiones' using errcode = '22023';
  end if;
  if exists (select 1 from productos where lower(sku) = lower(v_sku)) then
    raise exception 'Ya existe un producto con el código %', v_sku using errcode = '23505';
  end if;
  r := _producto_desde_json(p, null::productos);
  r.id := gen_random_uuid();
  r.sku := v_sku;
  r.activo := coalesce((p ->> 'activo')::boolean, true);
  r.clave_creacion := p_clave;
  r.creado_en := now();
  r.actualizado_en := now();
  r.caracteristicas := '{}';
  r.orden := coalesce((p ->> 'orden')::int, (select coalesce(max(orden), 0) + 10 from productos));
  insert into productos select r.*;
  select * into r from productos where id = r.id;
  perform _auditar_catalogo('crear_producto', 'productos', r.id::text, jsonb_build_object('sku', r.sku, 'nombre', r.nombre));
  return jsonb_build_object('ok', true, 'repetido', false, 'producto', to_jsonb(r));
end $$;

-- Modificar. p_version = actualizado_en que vio el formulario: si otro cambio llegó antes, se avisa.
-- Reenviar los mismos valores (reintento) no cambia nada ni genera historial.
create or replace function actualizar_producto(p_id uuid, p jsonb, p_version timestamptz) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  actual productos;
  r productos;
  v_cambios jsonb;
begin
  perform _exigir_propietario_catalogo();
  select * into actual from productos where id = p_id for update;
  if not found then raise exception 'Producto no encontrado' using errcode = 'P0002'; end if;
  if (p ->> 'sku') is not null and upper(trim(p ->> 'sku')) <> actual.sku then
    raise exception 'El código de un producto no se puede cambiar' using errcode = '22023';
  end if;
  r := _producto_desde_json(p, actual);
  select coalesce(jsonb_object_agg(n.key, jsonb_build_object('antes', o.value, 'ahora', n.value)), '{}'::jsonb) into v_cambios
    from jsonb_each(to_jsonb(r)) n join jsonb_each(to_jsonb(actual)) o using (key)
    where n.value is distinct from o.value and n.key not in ('actualizado_en');
  if v_cambios = '{}'::jsonb then
    return jsonb_build_object('ok', true, 'sinCambios', true, 'producto', to_jsonb(actual));
  end if;
  if p_version is null or date_trunc('milliseconds', p_version) <> date_trunc('milliseconds', actual.actualizado_en) then
    raise exception 'El producto cambió mientras lo editabas. Recarga la página para ver los valores actuales.' using errcode = 'RM409';
  end if;
  update productos set nombre = r.nombre, descripcion = r.descripcion, presentacion = r.presentacion, categoria = r.categoria,
    venta_empresas = r.venta_empresas, venta_domicilio = r.venta_domicilio, es_precio_demo = r.es_precio_demo,
    retornable = r.retornable, controla_stock = r.controla_stock, stock_disponible = r.stock_disponible,
    precio_neto = r.precio_neto, precio_domicilio = r.precio_domicilio,
    precio_envase_neto = r.precio_envase_neto, precio_envase_domicilio = r.precio_envase_domicilio,
    unidades_carga = r.unidades_carga, orden = r.orden
  where id = p_id returning * into r;
  perform _auditar_catalogo('actualizar_producto', 'productos', p_id::text, jsonb_build_object('sku', r.sku, 'cambios', v_cambios));
  return jsonb_build_object('ok', true, 'sinCambios', false, 'producto', to_jsonb(r));
end $$;

-- Habilitar / deshabilitar. Idempotente.
create or replace function cambiar_estado_producto(p_id uuid, p_activo boolean) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare r productos;
begin
  perform _exigir_propietario_catalogo();
  if p_activo is null then raise exception 'Indica el estado' using errcode = '22023'; end if;
  select * into r from productos where id = p_id for update;
  if not found then raise exception 'Producto no encontrado' using errcode = 'P0002'; end if;
  if r.activo = p_activo then return jsonb_build_object('ok', true, 'sinCambios', true, 'producto', to_jsonb(r)); end if;
  update productos set activo = p_activo where id = p_id returning * into r;
  perform _auditar_catalogo(case when p_activo then 'habilitar_producto' else 'deshabilitar_producto' end, 'productos', p_id::text, jsonb_build_object('sku', r.sku));
  return jsonb_build_object('ok', true, 'sinCambios', false, 'producto', to_jsonb(r));
end $$;

-- Crear o modificar una categoría (el código no cambia). Las categorías no se borran: se desactivan.
create or replace function guardar_categoria(p_codigo text, p_nombre text, p_cuenta_minimo boolean, p_activa boolean, p_orden int) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  r categorias_producto;
  existia boolean;
begin
  perform _exigir_propietario_catalogo();
  p_codigo := lower(trim(coalesce(p_codigo, '')));
  if p_codigo !~ '^[a-z0-9_]{2,30}$' then raise exception 'El código de la categoría debe tener de 2 a 30 letras minúsculas, números o _' using errcode = '22023'; end if;
  if length(trim(coalesce(p_nombre, ''))) not between 2 and 60 then raise exception 'El nombre de la categoría debe tener entre 2 y 60 caracteres' using errcode = '22023'; end if;
  if p_cuenta_minimo is null or p_activa is null then raise exception 'Datos de la categoría incompletos' using errcode = '22023'; end if;
  if coalesce(p_orden, 0) not between 0 and 10000 then raise exception 'Orden no válido' using errcode = '22023'; end if;
  select true into existia from categorias_producto where codigo = p_codigo for update;
  insert into categorias_producto (codigo, nombre, cuenta_minimo_bidones, activa, orden)
    values (p_codigo, trim(p_nombre), p_cuenta_minimo, p_activa, coalesce(p_orden, 0))
    on conflict (codigo) do update set nombre = excluded.nombre, cuenta_minimo_bidones = excluded.cuenta_minimo_bidones,
      activa = excluded.activa, orden = excluded.orden
  returning * into r;
  perform _auditar_catalogo(case when existia then 'actualizar_categoria' else 'crear_categoria' end, 'categorias_producto', r.codigo, to_jsonb(r));
  return jsonb_build_object('ok', true, 'categoria', to_jsonb(r));
end $$;

revoke execute on function _exigir_propietario_catalogo(), _producto_desde_json(jsonb, productos), _auditar_catalogo(text, text, text, jsonb),
  proteger_codigo_producto(), proteger_borrado_producto(), registrar_cambios_precio(), copiar_presentacion_linea() from public, anon, authenticated;
revoke execute on function crear_producto(jsonb, uuid), actualizar_producto(uuid, jsonb, timestamptz), cambiar_estado_producto(uuid, boolean),
  guardar_categoria(text, text, boolean, boolean, int) from public, anon;
grant execute on function crear_producto(jsonb, uuid), actualizar_producto(uuid, jsonb, timestamptz), cambiar_estado_producto(uuid, boolean),
  guardar_categoria(text, text, boolean, boolean, int) to authenticated;

-- =====================================================================
-- 7. Pedidos a domicilio: mínimo por categoría, stock y presentación en la línea
--    (misma función que 20261026000002, con esos tres cambios)
-- =====================================================================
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
    -- Stock manual (etapa 5.4): no se vende más de lo disponible; el sistema no lo descuenta solo.
    if p.controla_stock and p.stock_disponible < v_cant then
      errores := array_append(errores, format('Stock insuficiente de %s: disponibles %s.', p.nombre, p.stock_disponible)); continue;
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
    if exists (select 1 from categorias_producto k where k.codigo = p.categoria and k.cuenta_minimo_bidones) then bidones := bidones + v_cant; end if;
    carga := carga + v_cant * p.unidades_carga;
    lineas := lineas || jsonb_build_object(
      'productoId', lower(p.sku), 'sku', p.sku, 'nombre', p.nombre, 'presentacion', p.presentacion, 'cantidad', v_cant,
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
  -- El mínimo se cuenta en unidades de las categorías marcadas "cuenta para el mínimo" (bidones de cualquier formato).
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

-- =====================================================================
-- 8. Precio visto en el formulario
--    El navegador envía el total que mostró (totalMostrado). Si al confirmar el total calculado en la
--    base es otro (cambió un precio o la disponibilidad), no se crea el pedido y se pide revisar.
--    Los reintentos de un pedido ya creado no se comparan (devuelven el pedido existente).
-- =====================================================================
create or replace function _verificar_total_mostrado(p jsonb) returns void
language plpgsql stable security definer set search_path = public as $$
declare
  v_key uuid;
  v_comuna text;
  cot jsonb;
begin
  if jsonb_typeof(p -> 'totalMostrado') is distinct from 'number' then return; end if;
  begin
    v_key := (p ->> 'idempotencyKey')::uuid;
  exception when others then return;
  end;
  if exists (select 1 from pedidos_domicilio where idempotency_key = v_key) then return; end if;
  select comuna into v_comuna from cobertura_comunas where activa and texto_busqueda(comuna) = texto_busqueda(trim(coalesce(p ->> 'comuna', '')));
  cot := cotizar_pedido_domicilio(p -> 'lineas', v_comuna);
  if (cot ->> 'ok')::boolean and (cot ->> 'total')::numeric <> (p ->> 'totalMostrado')::numeric then
    raise exception 'Los precios cambiaron mientras completabas el pedido: el total ahora es $%. Revisa el resumen actualizado y vuelve a confirmar.',
      replace(to_char((cot ->> 'total')::bigint, 'FM999G999G999'), ',', '.') using errcode = 'RM409';
  end if;
end $$;
revoke execute on function _verificar_total_mostrado(jsonb) from public, anon, authenticated;

create or replace function crear_pedido_domicilio(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
begin
  perform _verificar_total_mostrado(p);
  return _crear_pedido_domicilio(p, null, case when auth.uid() is not null and es_propietario() then 'propietario' else 'web' end);
end $$;

create or replace function crear_pedido_vendedor(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare v uuid := mi_vendedor();
begin
  if v is null then raise exception 'No autorizado' using errcode = '42501'; end if;
  perform _verificar_total_mostrado(p);
  return _crear_pedido_domicilio(p, v, 'vendedor');
end $$;

create or replace function crear_pedido_propietario(p jsonb, p_vendedor uuid default null) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
begin
  if auth.uid() is null or not es_propietario() then raise exception 'No autorizado' using errcode = '42501'; end if;
  if p_vendedor is not null and not exists (select 1 from vendedores where id = p_vendedor and activo and user_id is not null) then
    raise exception 'El vendedor seleccionado no está activo' using errcode = '22023';
  end if;
  perform _verificar_total_mostrado(p);
  return _crear_pedido_domicilio(p, p_vendedor, case when p_vendedor is null then 'propietario' else 'vendedor' end, 'propietario');
end $$;
