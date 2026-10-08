-- =====================================================================
-- Seguridad: aislamiento por empresa con Row Level Security.
--
-- Principios:
-- * Un cliente solo ve filas de las empresas de las que es miembro.
-- * Los clientes NO escriben directamente montos, estados ni crédito:
--   aceptar cotizaciones, crear pedidos y subir pagos pasa por el servidor
--   (service_role), que revalida y audita. Aquí solo se les permite
--   mantener sus contactos y direcciones.
-- * El staff tiene permisos por rol.
-- =====================================================================

create or replace function es_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from staff where user_id = auth.uid() and activo);
$$;

create or replace function staff_con_rol(variadic roles rol_staff[]) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from staff where user_id = auth.uid() and activo and rol = any(roles));
$$;

create or replace function mis_empresas() returns setof uuid
language sql stable security definer set search_path = public as $$
  select empresa_id from miembros_empresa where user_id = auth.uid();
$$;

create or replace function puedo_editar_empresa(e uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from miembros_empresa
                 where user_id = auth.uid() and empresa_id = e and rol in ('titular', 'comprador'));
$$;

-- Activa RLS en todas las tablas
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- ---------- Catálogo y reglas: lectura pública, escritura admin ----------
create policy cfg_lectura   on configuracion      for select using (true);
create policy cfg_admin     on configuracion      for all using (staff_con_rol('admin')) with check (staff_con_rol('admin'));
create policy fse_lectura   on fechas_sin_entrega for select using (true);
create policy fse_admin     on fechas_sin_entrega for all using (staff_con_rol('admin')) with check (staff_con_rol('admin'));
create policy prod_lectura  on productos          for select using (activo or es_staff());
create policy prod_admin    on productos          for all using (staff_con_rol('admin')) with check (staff_con_rol('admin'));
create policy tramo_lectura on tramos_descuento   for select using (activo or es_staff());
create policy tramo_admin   on tramos_descuento   for all using (staff_con_rol('admin')) with check (staff_con_rol('admin'));
create policy cob_lectura   on cobertura_comunas  for select using (true);
create policy cob_admin     on cobertura_comunas  for all using (staff_con_rol('admin')) with check (staff_con_rol('admin'));
create policy hp_staff      on historial_precios  for select using (es_staff());

-- ---------- Staff ----------
create policy staff_yo      on staff for select using (user_id = auth.uid() or es_staff());
create policy staff_admin   on staff for all using (staff_con_rol('admin')) with check (staff_con_rol('admin'));

-- ---------- Empresas y sus datos ----------
create policy emp_lectura   on empresas for select using (id in (select mis_empresas()) or es_staff());
create policy emp_staff     on empresas for all using (staff_con_rol('admin', 'ventas', 'finanzas')) with check (staff_con_rol('admin', 'ventas', 'finanzas'));
create policy notas_staff   on notas_empresa for all using (es_staff()) with check (es_staff());

create policy miem_lectura  on miembros_empresa for select using (user_id = auth.uid() or empresa_id in (select mis_empresas()) or es_staff());
create policy miem_staff    on miembros_empresa for all using (staff_con_rol('admin', 'ventas')) with check (staff_con_rol('admin', 'ventas'));

create policy cont_lectura  on contactos for select using (empresa_id in (select mis_empresas()) or es_staff());
create policy cont_cliente  on contactos for insert with check (puedo_editar_empresa(empresa_id));
create policy cont_cli_upd  on contactos for update using (puedo_editar_empresa(empresa_id)) with check (puedo_editar_empresa(empresa_id));
create policy cont_staff    on contactos for all using (es_staff()) with check (es_staff());

create policy dir_lectura   on direcciones for select using (empresa_id in (select mis_empresas()) or es_staff());
create policy dir_cliente   on direcciones for insert with check (puedo_editar_empresa(empresa_id));
create policy dir_cli_upd   on direcciones for update using (puedo_editar_empresa(empresa_id)) with check (puedo_editar_empresa(empresa_id));
create policy dir_staff     on direcciones for all using (es_staff()) with check (es_staff());

-- ---------- Documentos comerciales: el cliente solo lee los suyos ----------
create policy cot_lectura   on cotizaciones for select using (empresa_id in (select mis_empresas()) or es_staff());
create policy cot_staff     on cotizaciones for all using (staff_con_rol('admin', 'ventas')) with check (staff_con_rol('admin', 'ventas'));
create policy lcot_lectura  on lineas_cotizacion for select using (
  cotizacion_id in (select id from cotizaciones where empresa_id in (select mis_empresas())) or es_staff());
create policy lcot_staff    on lineas_cotizacion for all using (staff_con_rol('admin', 'ventas')) with check (staff_con_rol('admin', 'ventas'));

create policy ped_lectura   on pedidos for select using (empresa_id in (select mis_empresas()) or es_staff());
create policy ped_staff     on pedidos for all using (es_staff()) with check (es_staff());
create policy lped_lectura  on lineas_pedido for select using (
  pedido_id in (select id from pedidos where empresa_id in (select mis_empresas())) or es_staff());
create policy lped_staff    on lineas_pedido for all using (es_staff()) with check (es_staff());
create policy ent_lectura   on entregas for select using (
  pedido_id in (select id from pedidos where empresa_id in (select mis_empresas())) or es_staff());
create policy ent_staff     on entregas for all using (es_staff()) with check (es_staff());

create policy sus_lectura   on suscripciones for select using (empresa_id in (select mis_empresas()) or es_staff());
create policy sus_staff     on suscripciones for all using (staff_con_rol('admin', 'ventas')) with check (staff_con_rol('admin', 'ventas'));

create policy pago_lectura  on pagos for select using (empresa_id in (select mis_empresas()) or es_staff());
create policy pago_staff    on pagos for all using (staff_con_rol('admin', 'finanzas')) with check (staff_con_rol('admin', 'finanzas'));

create policy fac_lectura   on facturas for select using (empresa_id in (select mis_empresas()) or es_staff());
create policy fac_staff     on facturas for all using (staff_con_rol('admin', 'finanzas')) with check (staff_con_rol('admin', 'finanzas'));
create policy evf_staff     on eventos_factura for select using (staff_con_rol('admin', 'finanzas'));

-- ---------- Conversaciones ----------
create policy conv_lectura  on conversaciones for select using (user_id = auth.uid() or es_staff());
create policy conv_staff    on conversaciones for update using (staff_con_rol('admin', 'ventas')) with check (staff_con_rol('admin', 'ventas'));
create policy msj_lectura   on mensajes for select using (
  conversacion_id in (select id from conversaciones where user_id = auth.uid()) or es_staff());
create policy msj_staff     on mensajes for insert with check (staff_con_rol('admin', 'ventas') and autor = 'humano');

-- ---------- Interno ----------
create policy aud_staff     on auditoria   for select using (staff_con_rol('admin'));
-- idempotencia: sin políticas => solo service_role

-- ---------- Almacenamiento privado de documentos (Supabase Storage) ----------
-- Ruta de archivos: documentos/<empresa_id>/<tipo>/<archivo>
do $$
begin
  if to_regclass('storage.objects') is not null then
    insert into storage.buckets (id, name, public) values ('documentos', 'documentos', false)
      on conflict (id) do nothing;
    execute $p$
      create policy docs_lectura on storage.objects for select using (
        bucket_id = 'documentos' and (
          es_staff() or (storage.foldername(name))[1] in (select id::text from mis_empresas() as id)
        ))
    $p$;
    execute $p$
      create policy docs_staff on storage.objects for all
        using (bucket_id = 'documentos' and es_staff())
        with check (bucket_id = 'documentos' and es_staff())
    $p$;
  end if;
end $$;
