-- =====================================================================
-- Ríos de Manantiales · Esquema base
-- Montos en CLP enteros (bigint). Precios de catálogo NETOS.
-- Estados de pedido, pago, despacho y facturación son independientes.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------- Tipos ----------
create type rol_staff        as enum ('admin', 'ventas', 'finanzas', 'reparto');
create type rol_cliente      as enum ('titular', 'comprador', 'lector');
create type categoria_prod   as enum ('bidon', 'dispensador', 'accesorio');
create type frecuencia       as enum ('puntual', 'semanal', 'quincenal', 'mensual');
create type estado_cotiz     as enum ('borrador', 'enviada', 'aceptada', 'rechazada', 'vencida', 'reemplazada', 'derivada');
create type estado_pedido    as enum ('confirmado', 'en_preparacion', 'cancelado', 'completado');
create type estado_pago      as enum ('pendiente', 'parcial', 'pagado', 'credito_autorizado', 'reembolsado');
create type estado_despacho  as enum ('por_programar', 'programado', 'en_ruta', 'entregado', 'fallido');
create type estado_factura   as enum ('pendiente_facturacion', 'solicitada', 'emitida', 'rechazada', 'fallida', 'anulada');
create type medio_pago       as enum ('transferencia', 'efectivo', 'otro');
create type estado_verif     as enum ('por_verificar', 'verificado', 'rechazado');
create type canal_conv       as enum ('web', 'whatsapp', 'portal');
create type estado_conv      as enum ('agente', 'humano', 'cerrada');
create type autor_mensaje    as enum ('cliente', 'agente', 'humano', 'sistema');

-- ---------- Utilidad ----------
create or replace function set_actualizado() returns trigger language plpgsql as $$
begin new.actualizado_en := now(); return new; end $$;

-- ---------- Configuración del negocio (una sola fila) ----------
create table configuracion (
  id                       smallint primary key default 1 check (id = 1),
  razon_social             text not null,
  nombre_fantasia          text not null,
  rut                      text not null,
  giro                     text not null,
  direccion                text not null,
  telefono                 text not null,
  whatsapp                 text not null,
  correos_ventas           text[] not null default '{}',
  horario_atencion         text not null,
  sitio_web                text,
  -- reglas comerciales (las lee el motor de cotizaciones)
  tasa_iva                 numeric(5,4) not null default 0.19 check (tasa_iva >= 0 and tasa_iva < 1),
  vigencia_cotizacion_dias int  not null default 15 check (vigencia_cotizacion_dias > 0),
  anticipacion_horas       int  not null default 24 check (anticipacion_horas >= 0),
  hora_inicio_entrega      int  not null default 8  check (hora_inicio_entrega between 0 and 23),
  hora_fin_entrega         int  not null default 17 check (hora_fin_entrega between 1 and 24),
  dias_entrega             int[] not null default '{1,2,3,4,5}',
  pedido_minimo_neto       bigint not null default 0,
  pedido_minimo_unidades   int not null default 0,
  agente_max_unidades_linea int not null default 500,
  agente_max_neto          bigint not null default 3000000,
  medios_pago              text[] not null default '{transferencia,efectivo}',
  plazo_credito_dias       int not null default 30,
  permitir_precios_demo    boolean not null default true,
  zona_horaria             text not null default 'America/Santiago',
  actualizado_en           timestamptz not null default now(),
  check (hora_fin_entrega > hora_inicio_entrega)
);

create table fechas_sin_entrega (
  fecha   date primary key,
  motivo  text not null
);

-- ---------- Personal interno ----------
create table staff (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  nombre     text not null,
  rol        rol_staff not null,
  activo     boolean not null default true,
  creado_en  timestamptz not null default now()
);

-- ---------- Empresas clientes ----------
create table empresas (
  id                   uuid primary key default gen_random_uuid(),
  rut                  text not null unique,           -- formato 77169576-0
  razon_social         text not null,
  nombre_fantasia      text,
  giro                 text,
  direccion_facturacion text,
  comuna_facturacion   text,
  correo_facturacion   text,
  credito_autorizado   boolean not null default false, -- solo lo cambia staff
  limite_credito_neto  bigint not null default 0,
  credito_autorizado_por uuid references staff(user_id),
  creado_en            timestamptz not null default now(),
  actualizado_en       timestamptz not null default now()
);
create trigger empresas_upd before update on empresas for each row execute function set_actualizado();

-- Notas internas en tabla aparte: el cliente nunca puede leerlas
create table notas_empresa (
  id          bigint generated always as identity primary key,
  empresa_id  uuid not null references empresas(id) on delete cascade,
  autor_id    uuid references staff(user_id),
  nota        text not null,
  creado_en   timestamptz not null default now()
);

-- Usuarios del portal y la empresa a la que pertenecen
create table miembros_empresa (
  empresa_id  uuid not null references empresas(id) on delete cascade,
  user_id     uuid not null references auth.users(id) on delete cascade,
  rol         rol_cliente not null default 'comprador',
  creado_en   timestamptz not null default now(),
  primary key (empresa_id, user_id)
);
create index on miembros_empresa (user_id);

create table contactos (
  id          uuid primary key default gen_random_uuid(),
  empresa_id  uuid not null references empresas(id) on delete cascade,
  nombre      text not null,
  cargo       text,
  correo      text,
  telefono    text,
  es_principal boolean not null default false,
  creado_en   timestamptz not null default now()
);
create index on contactos (empresa_id);

create table direcciones (
  id          uuid primary key default gen_random_uuid(),
  empresa_id  uuid not null references empresas(id) on delete cascade,
  alias       text not null default 'Principal',
  direccion   text not null,
  comuna      text not null,
  referencia  text,
  activa      boolean not null default true,
  creado_en   timestamptz not null default now()
);
create index on direcciones (empresa_id);

-- ---------- Catálogo ----------
create table productos (
  id               uuid primary key default gen_random_uuid(),
  sku              text not null unique,
  nombre           text not null,
  categoria        categoria_prod not null,
  descripcion      text,
  caracteristicas  text[] not null default '{}',
  imagen_url       text,
  precio_neto      bigint check (precio_neto is null or precio_neto >= 0),
  es_precio_demo   boolean not null default false,
  activo           boolean not null default true,
  controla_stock   boolean not null default false,
  stock_disponible int not null default 0 check (stock_disponible >= 0),
  orden            int not null default 0,
  actualizado_en   timestamptz not null default now()
);
create trigger productos_upd before update on productos for each row execute function set_actualizado();

-- Historial de precios (se llena por trigger)
create table historial_precios (
  id           bigint generated always as identity primary key,
  producto_id  uuid not null references productos(id) on delete cascade,
  precio_neto  bigint,
  es_precio_demo boolean not null,
  vigente_desde timestamptz not null default now(),
  cambiado_por uuid
);
create or replace function registrar_precio() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' or new.precio_neto is distinct from old.precio_neto or new.es_precio_demo is distinct from old.es_precio_demo then
    insert into historial_precios (producto_id, precio_neto, es_precio_demo, cambiado_por)
    values (new.id, new.precio_neto, new.es_precio_demo, auth.uid());
  end if;
  return new;
end $$;
create trigger productos_precio after insert or update on productos for each row execute function registrar_precio();

create table tramos_descuento (
  id              uuid primary key default gen_random_uuid(),
  producto_id     uuid references productos(id) on delete cascade,
  categoria       categoria_prod,
  cantidad_minima int not null check (cantidad_minima > 0),
  porcentaje      numeric(5,2) not null check (porcentaje > 0 and porcentaje <= 50),
  solo_recurrente boolean not null default false,
  activo          boolean not null default true,
  creado_en       timestamptz not null default now(),
  check (producto_id is null or categoria is null)
);

create table cobertura_comunas (
  comuna               text primary key,
  costo_despacho_neto  bigint not null default 0 check (costo_despacho_neto >= 0),
  activa               boolean not null default true
);

-- ---------- Cotizaciones (con versiones) ----------
create sequence folio_cotizacion_seq;

create table cotizaciones (
  id              uuid primary key default gen_random_uuid(),
  folio           text not null,                 -- COT-2026-000001, compartido entre versiones
  version         int  not null default 1,
  empresa_id      uuid references empresas(id),  -- null mientras es un prospecto
  prospecto       jsonb,                          -- datos del contacto si aún no hay empresa
  conversacion_id uuid,
  direccion_id    uuid references direcciones(id),
  comuna          text not null,
  direccion_texto text,
  frecuencia      frecuencia not null default 'puntual',
  fecha_entrega   date not null,
  ventana_entrega text not null,
  subtotal_neto   bigint not null,
  descuento_neto  bigint not null,
  despacho_neto   bigint not null,
  neto_afecto     bigint not null,
  tasa_iva        numeric(5,4) not null,
  iva             bigint not null,
  total           bigint not null,
  condicion_pago  text not null,
  fecha_emision   date not null,
  valida_hasta    date not null,
  usa_datos_demo  boolean not null default false,
  reglas_aplicadas jsonb not null,                -- copia de reglas al momento de cotizar
  solicitud       jsonb not null,                 -- entrada exacta del motor (para revalidar)
  estado          estado_cotiz not null default 'borrador',
  aceptada_en     timestamptz,
  aceptada_por    uuid references auth.users(id),
  creada_por      text not null,                  -- 'agente' | 'staff:<uuid>' | 'portal:<uuid>'
  pdf_path        text,
  creado_en       timestamptz not null default now(),
  unique (folio, version),
  check (total = neto_afecto + iva),
  check (neto_afecto = subtotal_neto - descuento_neto + despacho_neto)
);
create index on cotizaciones (empresa_id);
-- Solo una versión vigente por folio
create unique index cotizacion_version_vigente on cotizaciones (folio)
  where estado in ('borrador', 'enviada', 'aceptada');

create table lineas_cotizacion (
  id                    uuid primary key default gen_random_uuid(),
  cotizacion_id         uuid not null references cotizaciones(id) on delete cascade,
  producto_id           uuid not null references productos(id),
  sku                   text not null,
  nombre                text not null,
  cantidad              int not null check (cantidad > 0),
  precio_unitario_neto  bigint not null,
  subtotal_neto         bigint not null,
  descuento_porcentaje  numeric(5,2) not null default 0,
  descuento_neto        bigint not null default 0,
  total_linea_neto      bigint not null,
  tramo_descuento_id    uuid,
  es_precio_demo        boolean not null default false,
  check (subtotal_neto = cantidad * precio_unitario_neto),
  check (total_linea_neto = subtotal_neto - descuento_neto)
);
create index on lineas_cotizacion (cotizacion_id);

create or replace function siguiente_folio_cotizacion() returns text language sql as $$
  select 'COT-' || to_char(now() at time zone 'America/Santiago', 'YYYY') || '-' || lpad(nextval('folio_cotizacion_seq')::text, 6, '0');
$$;

-- ---------- Pedidos ----------
create sequence folio_pedido_seq;

create table pedidos (
  id               uuid primary key default gen_random_uuid(),
  folio            text not null unique default ('PED-' || lpad(nextval('folio_pedido_seq')::text, 6, '0')),
  empresa_id       uuid not null references empresas(id),
  cotizacion_id    uuid references cotizaciones(id),
  idempotency_key  text not null unique,           -- evita pedidos duplicados por reintentos
  direccion_id     uuid references direcciones(id),
  comuna           text not null,
  direccion_texto  text not null,
  fecha_entrega    date not null,
  subtotal_neto    bigint not null,
  descuento_neto   bigint not null,
  despacho_neto    bigint not null,
  neto_afecto      bigint not null,
  tasa_iva         numeric(5,4) not null,
  iva              bigint not null,
  total            bigint not null,
  condicion_pago   text not null,
  condiciones      jsonb not null,                 -- copia de reglas usadas
  estado           estado_pedido   not null default 'confirmado',
  estado_pago      estado_pago     not null default 'pendiente',
  estado_despacho  estado_despacho not null default 'por_programar',
  estado_facturacion estado_factura not null default 'pendiente_facturacion',
  monto_pagado     bigint not null default 0,
  suscripcion_id   uuid,
  creado_por       text not null,
  creado_en        timestamptz not null default now(),
  actualizado_en   timestamptz not null default now(),
  check (total = neto_afecto + iva),
  check (monto_pagado >= 0)
);
create unique index pedido_unico_por_cotizacion on pedidos (cotizacion_id) where cotizacion_id is not null;
create index on pedidos (empresa_id);
create trigger pedidos_upd before update on pedidos for each row execute function set_actualizado();

create table lineas_pedido (
  id                   uuid primary key default gen_random_uuid(),
  pedido_id            uuid not null references pedidos(id) on delete cascade,
  producto_id          uuid not null references productos(id),
  sku                  text not null,
  nombre               text not null,
  cantidad             int not null check (cantidad > 0),
  precio_unitario_neto bigint not null,
  descuento_neto       bigint not null default 0,
  total_linea_neto     bigint not null
);
create index on lineas_pedido (pedido_id);

create table entregas (
  id             uuid primary key default gen_random_uuid(),
  pedido_id      uuid not null references pedidos(id) on delete cascade,
  fecha_programada date not null,
  estado         estado_despacho not null default 'programado',
  repartidor_id  uuid references staff(user_id),
  entregado_en   timestamptz,
  recibido_por   text,
  observaciones  text,
  creado_en      timestamptz not null default now()
);
create index on entregas (pedido_id);

-- Suministro recurrente
create table suscripciones (
  id             uuid primary key default gen_random_uuid(),
  empresa_id     uuid not null references empresas(id) on delete cascade,
  direccion_id   uuid references direcciones(id),
  frecuencia     frecuencia not null check (frecuencia <> 'puntual'),
  lineas         jsonb not null,                   -- [{producto_id, cantidad}]
  proxima_fecha  date,
  estado         text not null default 'solicitada' check (estado in ('solicitada','activa','pausada','cancelada')),
  creado_en      timestamptz not null default now()
);
alter table pedidos add constraint pedidos_suscripcion_fk foreign key (suscripcion_id) references suscripciones(id);

-- ---------- Pagos ----------
create table pagos (
  id               uuid primary key default gen_random_uuid(),
  empresa_id       uuid not null references empresas(id),
  pedido_id        uuid references pedidos(id),
  factura_id       uuid,
  monto            bigint not null check (monto > 0),
  medio            medio_pago not null,
  referencia       text,                            -- n° transferencia, etc.
  comprobante_path text,                            -- archivo subido por el cliente
  -- Un comprobante subido NO marca el pedido como pagado: requiere verificación de staff
  estado           estado_verif not null default 'por_verificar',
  verificado_por   uuid references staff(user_id),
  verificado_en    timestamptz,
  idempotency_key  text unique,
  creado_en        timestamptz not null default now(),
  check (estado <> 'verificado' or verificado_por is not null)
);
create index on pagos (empresa_id);
create index on pagos (pedido_id);

-- ---------- Facturas electrónicas (documentos tributarios del proveedor) ----------
create table facturas (
  id                 uuid primary key default gen_random_uuid(),
  empresa_id         uuid not null references empresas(id),
  pedido_id          uuid not null references pedidos(id),
  tipo_dte           int not null default 33,       -- 33 factura afecta
  folio_sii          bigint,                         -- solo lo entrega el proveedor
  fecha_emision      date,
  fecha_vencimiento  date,
  neto               bigint not null,
  iva                bigint not null,
  total              bigint not null,
  monto_pagado       bigint not null default 0,
  estado             estado_factura not null default 'pendiente_facturacion',
  origen             text not null check (origen in ('proveedor', 'carga_manual')),
  proveedor          text,                           -- p.ej. 'bsale', 'openfactura'
  proveedor_id       text,                           -- id externo
  idempotency_key    text not null unique,           -- evita doble emisión
  pdf_path           text,
  xml_path           text,
  ultimo_error       text,
  intentos           int not null default 0,
  creado_en          timestamptz not null default now(),
  actualizado_en     timestamptz not null default now(),
  -- Una factura "emitida" exige folio SII y fecha (confirmación del proveedor o documento real cargado)
  check (estado <> 'emitida' or (folio_sii is not null and fecha_emision is not null)),
  check (total = neto + iva),
  unique (tipo_dte, folio_sii)
);
-- Un pedido no puede tener dos facturas activas
create unique index factura_activa_por_pedido on facturas (pedido_id) where estado in ('solicitada', 'emitida');
create index on facturas (empresa_id);
create trigger facturas_upd before update on facturas for each row execute function set_actualizado();
alter table pagos add constraint pagos_factura_fk foreign key (factura_id) references facturas(id);

create table eventos_factura (
  id          bigint generated always as identity primary key,
  factura_id  uuid not null references facturas(id) on delete cascade,
  tipo        text not null,                         -- solicitud, respuesta, error, webhook, correccion
  payload     jsonb,
  creado_en   timestamptz not null default now()
);

-- ---------- Agente: conversaciones ----------
create table conversaciones (
  id             uuid primary key default gen_random_uuid(),
  empresa_id     uuid references empresas(id),
  user_id        uuid references auth.users(id),
  canal          canal_conv not null default 'web',
  estado         estado_conv not null default 'agente',
  tomada_por     uuid references staff(user_id),
  motivo_derivacion text,
  datos_recopilados jsonb not null default '{}',
  creado_en      timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);
create trigger conversaciones_upd before update on conversaciones for each row execute function set_actualizado();
alter table cotizaciones add constraint cotizaciones_conv_fk foreign key (conversacion_id) references conversaciones(id);

create table mensajes (
  id              bigint generated always as identity primary key,
  conversacion_id uuid not null references conversaciones(id) on delete cascade,
  autor           autor_mensaje not null,
  contenido       text not null,
  herramienta     jsonb,                              -- llamadas a herramientas del agente
  creado_en       timestamptz not null default now()
);
create index on mensajes (conversacion_id, id);

-- ---------- Idempotencia genérica para endpoints ----------
create table idempotencia (
  clave        text primary key,
  alcance      text not null,
  respuesta    jsonb,
  creado_en    timestamptz not null default now()
);

-- ---------- Auditoría ----------
create table auditoria (
  id          bigint generated always as identity primary key,
  actor       text not null,                         -- 'agente', 'staff:<uuid>', 'cliente:<uuid>', 'sistema'
  accion      text not null,
  entidad     text not null,
  entidad_id  text,
  detalle     jsonb,
  creado_en   timestamptz not null default now()
);
create index on auditoria (entidad, entidad_id);
-- La auditoría solo admite inserciones
create or replace function auditoria_inmutable() returns trigger language plpgsql as $$
begin raise exception 'La auditoría no se puede modificar ni borrar'; end $$;
create trigger auditoria_no_upd before update or delete on auditoria for each row execute function auditoria_inmutable();
