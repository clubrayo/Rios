-- =====================================================================
-- 50 PEDIDOS A DOMICILIO DE PRUEBA en comunas con cobertura.
--
-- Uso: Supabase › SQL Editor › pegar y ejecutar (como administrador).
-- Úsalo en un proyecto de PRUEBAS o bórralos después con
-- supabase/pruebas/borrar_pedidos_prueba.sql.
--
-- Cada pedido se crea con crear_pedido_domicilio(), la misma función del
-- formulario público: la base valida cobertura, fecha, mínimo de 4 bidones y
-- calcula precios, envases e IVA. Nada se inventa en los montos.
--
-- Qué genera:
--  * Recorre las comunas con cobertura (todas al menos una vez).
--  * Fechas: las 3 primeras fechas de reparto disponibles desde hoy.
--  * Productos variados: recambio de 20 L, compra de envases, 20 L + 10 L, solo 10 L.
--  * 1 de cada 3 con destinatario distinto del solicitante.
--  * Transferencia y efectivo alternados.
--  * 3 de cada 4 con ubicación APROXIMADA (centro de la comuna ± ~800 m, solo
--    para probar rutas); el resto queda "sin ubicar" para probar ese caso.
--  * Pedidos 1-35: confirmados por teléfono (algunos de transferencia, pagados).
--    Pedidos 36-50: pendientes de confirmación (no entran al reparto).
--  * Todos llevan la observación "PEDIDO DE PRUEBA" y nombres ficticios.
--
-- Límites anti-abuso de la base: máximo 60 pedidos cada 10 minutos (si lo
-- ejecutas dos veces seguidas, espera 10 minutos) y 3 pendientes por teléfono
-- (cada pedido usa un teléfono ficticio distinto).
-- =====================================================================
do $$
declare
  -- Comuna, latitud y longitud aproximadas del centro (solo para pruebas).
  zonas constant jsonb := '[
    ["Buin",-33.732,-70.742],["Cerrillos",-33.497,-70.716],["Cerro Navia",-33.425,-70.744],
    ["Colina",-33.200,-70.676],["Conchalí",-33.383,-70.676],["Estación Central",-33.461,-70.698],
    ["Huechuraba",-33.367,-70.636],["Independencia",-33.414,-70.665],["La Cisterna",-33.530,-70.664],
    ["La Florida",-33.522,-70.598],["La Granja",-33.537,-70.622],["La Reina",-33.448,-70.540],
    ["Lampa",-33.283,-70.878],["Las Condes",-33.411,-70.567],["Lo Barnechea",-33.352,-70.518],
    ["Lo Espejo",-33.521,-70.692],["Lo Prado",-33.444,-70.725],["Macul",-33.491,-70.598],
    ["Maipú",-33.510,-70.757],["María Pinto",-33.515,-71.120],["Ñuñoa",-33.456,-70.598],
    ["Padre Hurtado",-33.567,-70.815],["Pedro Aguirre Cerda",-33.492,-70.674],["Peñaflor",-33.606,-70.876],
    ["Peñalolén",-33.486,-70.542],["Providencia",-33.432,-70.609],["Pudahuel",-33.441,-70.760],
    ["Puente Alto",-33.611,-70.575],["Quilicura",-33.358,-70.728],["Quinta Normal",-33.429,-70.700],
    ["Recoleta",-33.405,-70.640],["Renca",-33.405,-70.727],["San Bernardo",-33.593,-70.700],
    ["San Miguel",-33.497,-70.651],["Santiago",-33.444,-70.651],["Vitacura",-33.390,-70.595]]';
  nombres constant text[] := array['Ana', 'Bruno', 'Carla', 'Diego', 'Elena', 'Felipe', 'Gloria', 'Hugo', 'Isabel', 'Jorge'];
  apellidos constant text[] := array['Prueba', 'Ensayo', 'Demo', 'Ficticio', 'Ejemplo'];
  fechas date[];
  z jsonb;
  i int;
  activas int;
  creados int := 0;
  lineas jsonb;
  extra jsonb;
  r jsonb;
  v_id uuid;
  v_total bigint;
  v_medio text;
  v_nombre text;
begin
  select array_agg(fecha order by fecha) into fechas
  from (select fecha from fechas_disponibles(14) where disponible order by fecha limit 3) f;
  if fechas is null then
    raise exception 'No hay fechas de reparto disponibles: revisa el horario y los feriados en Portal › Operación.';
  end if;

  select count(*) into activas from cobertura_comunas where activa;
  if activas = 0 then raise exception 'No hay comunas con cobertura.'; end if;

  for i in 1..50 loop
    z := zonas -> ((i - 1) % jsonb_array_length(zonas));
    -- Solo comunas que siguen con cobertura en la base
    if not exists (select 1 from cobertura_comunas where activa and texto_busqueda(comuna) = texto_busqueda(z ->> 0)) then
      raise notice 'Comuna sin cobertura, se omite: %', z ->> 0;
      continue;
    end if;

    lineas := case i % 5
      when 0 then '[{"productoId":"bid-20","cantidad":4,"envasesEntregados":4}]'                      -- recambio
      when 1 then '[{"productoId":"bid-20","cantidad":6,"envasesEntregados":4}]'                      -- compra 2 envases
      when 2 then '[{"productoId":"bid-20","cantidad":2},{"productoId":"bid-10","cantidad":2}]'        -- 20 L + 10 L
      when 3 then '[{"productoId":"bid-10","cantidad":5,"envasesEntregados":5}]'                      -- solo 10 L
      else        '[{"productoId":"bid-20","cantidad":8,"envasesEntregados":8}]'                      -- pedido grande
    end;
    v_medio := case when i % 2 = 1 then 'transferencia' else 'efectivo' end;
    v_nombre := 'Cliente ' || nombres[1 + (i - 1) % 10] || ' ' || apellidos[1 + (i - 1) % 5] || ' ' || lpad(i::text, 2, '0');

    extra := '{}'::jsonb;
    if i % 3 = 0 then
      extra := extra || jsonb_build_object('mismoReceptor', false,
        'destinatarioNombre', 'Receptor ' || apellidos[1 + i % 5] || ' ' || lpad(i::text, 2, '0'),
        'destinatarioTelefono', '+56 9 8' || lpad(i::text, 7, '0'));
    end if;
    if i % 4 <> 3 then
      extra := extra || jsonb_build_object(
        'lat', round(((z ->> 1)::numeric + (random() - 0.5) * 0.015)::numeric, 6),
        'lng', round(((z ->> 2)::numeric + (random() - 0.5) * 0.015)::numeric, 6));
    end if;

    r := crear_pedido_domicilio(jsonb_build_object(
      'idempotencyKey', gen_random_uuid(),
      'solicitanteNombre', v_nombre,
      'solicitanteTelefono', '+56 9 7' || lpad(i::text, 7, '0'),
      'solicitanteCorreo', 'prueba' || i || '@example.com',
      'mismoReceptor', true,
      'direccion', 'Calle Prueba ' || (100 + i * 37) || (case when i % 6 = 0 then ', depto. ' || (10 + i) else '' end),
      'comuna', z ->> 0,
      'referencias', case when i % 2 = 0 then 'Portón de prueba N° ' || i else null end,
      'instrucciones', case when i % 5 = 0 then 'Llamar al llegar (prueba)' else null end,
      'fechaEntrega', fechas[1 + (i - 1) % array_length(fechas, 1)],
      'medioPago', v_medio,
      'lineas', lineas,
      'observaciones', 'PEDIDO DE PRUEBA ' || lpad(i::text, 2, '0') || ' — generado por script'
    ) || extra);

    select id, total into v_id, v_total from pedidos_domicilio where numero = r ->> 'numero';
    creados := creados + 1;

    -- Pedidos 1-35: confirmados por teléfono (como lo haría Mauricio desde el portal).
    if i <= 35 then
      update pedidos_domicilio set
        confirmacion = 'confirmado', metodo_confirmacion = 'telefono', confirmado_en = now(),
        nota_confirmacion = 'Confirmación de prueba (script)',
        -- Algunas transferencias ya pagadas
        pago_estado = case when v_medio = 'transferencia' and i % 3 = 1 then 'pagado' else pago_estado end,
        monto_pagado = case when v_medio = 'transferencia' and i % 3 = 1 then v_total else monto_pagado end
      where id = v_id;
      insert into eventos_pedido (pedido_id, tipo, detalle, actor_tipo)
        values (v_id, 'confirmado_telefono', '{"nota":"Confirmación de prueba (script)"}', 'sistema');
    end if;
  end loop;

  raise notice 'Pedidos de prueba creados: % (fechas de entrega: %)', creados, array_to_string(fechas, ', ');
end $$;

-- Resumen por fecha y situación
select fecha_programada as fecha,
       count(*) as pedidos,
       count(*) filter (where confirmacion = 'confirmado') as confirmados,
       count(*) filter (where confirmacion = 'pendiente') as por_confirmar,
       count(*) filter (where geo_estado <> 'ubicado') as sin_ubicar,
       sum(total) as total_clp,
       (select sum(l.cantidad * l.unidades_carga) from lineas_pedido_domicilio l
          join pedidos_domicilio p2 on p2.id = l.pedido_id
         where p2.fecha_programada = p.fecha_programada and p2.observaciones like 'PEDIDO DE PRUEBA%') as carga
from pedidos_domicilio p
where observaciones like 'PEDIDO DE PRUEBA%'
group by fecha_programada
order by fecha_programada;
