-- =====================================================================
-- Semilla inicial
-- DATOS REALES: entregados por la empresa el 07-10-2026.
-- PRECIOS REALES: bidones 20 L ($2.650 neto) y 10 L ($1.900 neto), informados el 08-10-2026.
-- DATOS DEMO:   marcados con es_precio_demo = true. Deben reemplazarse
--               desde el panel antes de cotizar a clientes reales.
-- =====================================================================

-- ---------- Datos de la empresa (REALES) ----------
insert into configuracion (
  razon_social, nombre_fantasia, rut, giro, direccion, telefono, whatsapp,
  correos_ventas, horario_atencion, sitio_web,
  tasa_iva, vigencia_cotizacion_dias, anticipacion_horas,
  hora_inicio_entrega, hora_fin_entrega, dias_entrega,
  medios_pago, plazo_credito_dias, permitir_precios_demo
) values (
  'AGUA PURIFICADA RIOS DE MANANTIALES SPA',
  'Ríos de Manantiales',
  '77169576-0',
  'Comercialización de agua purificada envasada',
  'Manantiales 6083, Quinta Normal, Santiago',           -- PENDIENTE confirmar redacción exacta
  '+56985006457',
  '+56985006457',
  array['ventas1@riosdemanantiales.cl', 'ventas2@riosdemanantiales.cl', 'mrios@riosdemanantiales.cl'],
  'Agente de ventas 24/7. Entregas de 08:00 a 17:00 horas.',
  'https://riosdemanantiales.cl',
  0.19,          -- precios netos + IVA (real)
  15,            -- vigencia de cotizaciones (real)
  24,            -- pedidos con 24 h de anticipación (real)
  8, 17,         -- franja de entrega (real)
  '{1,2,3,4,5}', -- DEMO: días de reparto lunes a viernes, por confirmar
  array['transferencia', 'efectivo'],  -- real
  30,            -- facturación a 30 días (real, solo clientes con crédito autorizado)
  true           -- DEMO: cambiar a false cuando estén los precios reales
);

-- ---------- Cobertura: toda la Región Metropolitana, despacho gratis (REAL) ----------
insert into cobertura_comunas (comuna, costo_despacho_neto) values
  ('Cerrillos',0),('Cerro Navia',0),('Conchalí',0),('El Bosque',0),('Estación Central',0),
  ('Huechuraba',0),('Independencia',0),('La Cisterna',0),('La Florida',0),('La Granja',0),
  ('La Pintana',0),('La Reina',0),('Las Condes',0),('Lo Barnechea',0),('Lo Espejo',0),
  ('Lo Prado',0),('Macul',0),('Maipú',0),('Ñuñoa',0),('Pedro Aguirre Cerda',0),
  ('Peñalolén',0),('Providencia',0),('Pudahuel',0),('Quilicura',0),('Quinta Normal',0),
  ('Recoleta',0),('Renca',0),('San Joaquín',0),('San Miguel',0),('San Ramón',0),
  ('Santiago',0),('Vitacura',0),('Puente Alto',0),('Pirque',0),('San José de Maipo',0),
  ('Colina',0),('Lampa',0),('Tiltil',0),('San Bernardo',0),('Buin',0),
  ('Calera de Tango',0),('Paine',0),('Melipilla',0),('Alhué',0),('Curacaví',0),
  ('María Pinto',0),('San Pedro',0),('Talagante',0),('El Monte',0),('Isla de Maipo',0),
  ('Padre Hurtado',0),('Peñaflor',0);

-- ---------- Catálogo: formatos REALES; precios de bidones REALES, de dispensadores DEMO ----------
-- Stock: la empresa informó stock permanente => controla_stock = false.
insert into productos (sku, nombre, categoria, descripcion, precio_neto, es_precio_demo, controla_stock, orden) values
  ('BID-20',     'Bidón 20 litros',                        'bidon',       'Agua purificada en bidón de 20 L.',              2650,   false, false, 10),
  ('BID-10',     'Bidón 10 litros',                        'bidon',       'Agua purificada en bidón de 10 L.',              1900,   false, false, 20),
  ('DIS-SOB',    'Dispensador de sobremesa',               'dispensador', 'Dispensador para mesón o escritorio.',           25000,  true, false, 30),
  ('DIS-PED-CO', 'Dispensador pedestal con compresor',     'dispensador', 'Dispensador de pie con enfriamiento por compresor.', 120000, true, false, 40),
  ('DIS-PED-TV', 'Dispensador pedestal termo ventilador',  'dispensador', 'Dispensador de pie con sistema termo ventilador.', 85000,  true, false, 50),
  ('DIS-USB',    'Dispensador portátil USB',               'dispensador', 'Bomba portátil recargable por USB para bidón.',  8000,   true, false, 60);

-- Tramos de descuento: la empresa aún no los define. Sin filas => sin descuentos.
