-- =====================================================================
-- Cobertura de reparto informada por la empresa el 26-10-2026.
--
-- Migración INCREMENTAL para bases que ya tienen la semilla aplicada:
-- deja con cobertura (activa) solo estas 36 comunas y marca sin cobertura
-- las demás de la Región Metropolitana. No borra comunas, no cambia costos de
-- despacho y no toca pedidos existentes. En una instalación nueva la tabla está
-- vacía en este punto y la semilla (supabase/seed.sql) ya trae la misma lista.
-- Se puede ejecutar más de una vez con el mismo resultado.
-- =====================================================================
do $$
declare
  reparto text[] := array[
    'Buin', 'Cerrillos', 'Cerro Navia', 'Colina', 'Conchalí', 'Estación Central',
    'Huechuraba', 'Independencia', 'La Cisterna', 'La Florida', 'La Granja', 'La Reina',
    'Lampa', 'Las Condes', 'Lo Barnechea', 'Lo Espejo', 'Lo Prado', 'Macul',
    'Maipú', 'María Pinto', 'Ñuñoa', 'Padre Hurtado', 'Pedro Aguirre Cerda', 'Peñaflor',
    'Peñalolén', 'Providencia', 'Pudahuel', 'Puente Alto', 'Quilicura', 'Quinta Normal',
    'Recoleta', 'Renca', 'San Bernardo', 'San Miguel', 'Santiago', 'Vitacura'];
  faltan text[];
  activadas int;
  desactivadas int;
begin
  if not exists (select 1 from cobertura_comunas) then
    return; -- instalación nueva: la semilla carga la cobertura
  end if;

  -- Todas las comunas informadas deben existir (comparación sin tildes ni mayúsculas).
  select array_agg(r) into faltan from unnest(reparto) r
  where not exists (select 1 from cobertura_comunas c where texto_busqueda(c.comuna) = texto_busqueda(r));
  if faltan is not null then
    raise exception 'Comunas de reparto no encontradas en cobertura_comunas: %', array_to_string(faltan, ', ');
  end if;

  update cobertura_comunas c set activa = true
  where not c.activa and texto_busqueda(c.comuna) in (select texto_busqueda(r) from unnest(reparto) r);
  get diagnostics activadas = row_count;

  update cobertura_comunas c set activa = false
  where c.activa and texto_busqueda(c.comuna) not in (select texto_busqueda(r) from unnest(reparto) r);
  get diagnostics desactivadas = row_count;

  insert into auditoria (actor, accion, entidad, entidad_id, detalle)
  values ('sistema', 'cobertura_reparto_2026_10_26', 'cobertura_comunas', 'todas',
          jsonb_build_object('comunasConReparto', to_jsonb(reparto), 'activadas', activadas, 'desactivadas', desactivadas));
end $$;
