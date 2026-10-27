-- =====================================================================
-- Semilla inicial
-- DATOS REALES: entregados por la empresa el 07-10-2026.
-- PRECIOS REALES (26-10-2026): empresas 20 L $2.500 y 10 L $1.600 netos; domicilio con IVA incluido (ver productos).
-- DATOS DEMO:   marcados con es_precio_demo = true. Deben reemplazarse
--               desde el panel antes de cotizar a clientes reales.
-- =====================================================================

-- ---------- Datos de la empresa (REALES) ----------
insert into configuracion (
  razon_social, nombre_fantasia, rut, giro, direccion, telefono, whatsapp,
  correos_ventas, horario_atencion, sitio_web,
  tasa_iva, vigencia_cotizacion_dias, anticipacion_horas,
  hora_inicio_entrega, hora_fin_entrega, dias_entrega,
  medios_pago, plazo_credito_dias, permitir_precios_demo,
  horario_reparto, horario_atencion_telefonica, calendario_confirmado, pedido_minimo_unidades
) values (
  'AGUA PURIFICADA RIOS DE MANANTIALES SPA',
  'Ríos de Manantiales',
  '77169576-0',
  'Comercialización de agua purificada envasada',
  'Manantiales 6083, Quinta Normal, Santiago',           -- PENDIENTE confirmar redacción exacta
  '+56985006457',
  '+56985006457',
  array['ventas1@riosdemanantiales.cl', 'ventas2@riosdemanantiales.cl', 'mrios@riosdemanantiales.cl'],
  'Entregas de lunes a viernes de 08:30 a 17:30 y sábados de 09:00 a 14:00. Atención telefónica de lunes a viernes de 09:00 a 17:00 y sábados de 09:00 a 12:00.',
  'https://riosdemanantiales.cl',
  0.19,          -- precios netos + IVA (real)
  15,            -- vigencia de cotizaciones (real)
  24,            -- pedidos con 24 h de anticipación (real)
  8, 18,         -- referencia general; se derivan del horario por día (trigger)
  '{1,2,3,4,5,6}', -- se deriva del horario por día (trigger)
  array['transferencia', 'efectivo'],  -- real
  30,            -- facturación a 30 días (real, solo clientes con crédito autorizado)
  true,          -- DEMO: cambiar a false cuando estén los precios reales de dispensadores
  -- Horarios REALES (26-10-2026): reparto L-V 08:30-17:30 y sáb 09:00-14:00; atención L-V 09:00-17:00 y sáb 09:00-12:00
  '{"1":{"inicio":"08:30","fin":"17:30"},"2":{"inicio":"08:30","fin":"17:30"},"3":{"inicio":"08:30","fin":"17:30"},"4":{"inicio":"08:30","fin":"17:30"},"5":{"inicio":"08:30","fin":"17:30"},"6":{"inicio":"09:00","fin":"14:00"}}',
  '{"1":{"inicio":"09:00","fin":"17:00"},"2":{"inicio":"09:00","fin":"17:00"},"3":{"inicio":"09:00","fin":"17:00"},"4":{"inicio":"09:00","fin":"17:00"},"5":{"inicio":"09:00","fin":"17:00"},"6":{"inicio":"09:00","fin":"12:00"}}',
  true,          -- calendario confirmado por la empresa
  10             -- pedido mínimo de empresas: 10 bidones (real)
);

-- ---------- Cobertura (REAL, informada el 26-10-2026): 36 comunas con reparto y despacho sin costo ----------
-- Las otras comunas de la Región Metropolitana quedan registradas sin cobertura (activa = false).
insert into cobertura_comunas (comuna, costo_despacho_neto, activa) values
  ('Cerrillos',0,true),('Cerro Navia',0,true),('Conchalí',0,true),('El Bosque',0,false),
  ('Estación Central',0,true),('Huechuraba',0,true),('Independencia',0,true),('La Cisterna',0,true),
  ('La Florida',0,true),('La Granja',0,true),('La Pintana',0,false),('La Reina',0,true),
  ('Las Condes',0,true),('Lo Barnechea',0,true),('Lo Espejo',0,true),('Lo Prado',0,true),
  ('Macul',0,true),('Maipú',0,true),('Ñuñoa',0,true),('Pedro Aguirre Cerda',0,true),
  ('Peñalolén',0,true),('Providencia',0,true),('Pudahuel',0,true),('Quilicura',0,true),
  ('Quinta Normal',0,true),('Recoleta',0,true),('Renca',0,true),('San Joaquín',0,false),
  ('San Miguel',0,true),('San Ramón',0,false),('Santiago',0,true),('Vitacura',0,true),
  ('Puente Alto',0,true),('Pirque',0,false),('San José de Maipo',0,false),('Colina',0,true),
  ('Lampa',0,true),('Tiltil',0,false),('San Bernardo',0,true),('Buin',0,true),
  ('Calera de Tango',0,false),('Paine',0,false),('Melipilla',0,false),('Alhué',0,false),
  ('Curacaví',0,false),('María Pinto',0,true),('San Pedro',0,false),('Talagante',0,false),
  ('El Monte',0,false),('Isla de Maipo',0,false),('Padre Hurtado',0,true),('Peñaflor',0,true);

-- ---------- Catálogo: formatos REALES; precios de bidones REALES, de dispensadores DEMO ----------
-- Stock: la empresa informó stock permanente => controla_stock = false.
insert into productos (sku, nombre, categoria, descripcion, precio_neto, es_precio_demo, controla_stock, orden) values
  ('BID-20',     'Bidón 20 litros',                        'bidon',       'Agua purificada en bidón de 20 L.',              2500,   false, false, 10),
  ('BID-10',     'Bidón 10 litros',                        'bidon',       'Agua purificada en bidón de 10 L.',              1600,   false, false, 20),
  ('DIS-SOB',    'Dispensador de sobremesa',               'dispensador', 'Dispensador para mesón o escritorio.',           25000,  true, false, 30),
  ('DIS-PED-CO', 'Dispensador pedestal con compresor',     'dispensador', 'Dispensador de pie con enfriamiento por compresor.', 120000, true, false, 40),
  ('DIS-PED-TV', 'Dispensador pedestal termo ventilador',  'dispensador', 'Dispensador de pie con sistema termo ventilador.', 85000,  true, false, 50),
  ('DIS-USB',    'Dispensador portátil USB',               'dispensador', 'Bomba portátil recargable por USB para bidón.',  8000,   true, false, 60);

-- Precios REALES (26-10-2026). Empresas: neto + IVA. Domicilio: precio final con IVA incluido.
-- Envase retornable: recambio obligatorio o compra de envase nuevo; sin garantía.
--   20 L: recarga $2.500 + IVA (empresa) / $2.500 (hogar); envase nuevo $2.500 + IVA / $2.600 (recarga + envase = $5.100)
--   10 L: recarga $1.600 + IVA (empresa) / $1.600 (hogar); envase nuevo $2.100 + IVA / $2.100 (recarga + envase = $3.700)
update productos set retornable = true, precio_envase_neto = 2500, precio_domicilio = 2500, precio_envase_domicilio = 2600 where sku = 'BID-20';
update productos set retornable = true, precio_envase_neto = 2100, precio_domicilio = 1600, precio_envase_domicilio = 2100 where sku = 'BID-10';

-- Tramos de descuento: la empresa aún no los define. Sin filas => sin descuentos.
