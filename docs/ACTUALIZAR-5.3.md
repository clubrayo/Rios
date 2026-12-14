# Actualizar de la etapa 5.2 a la 5.3

1. **Respaldo** de la base (Supabase › Database › Backups).
2. Reemplazar el código por el de la etapa 5.3 (o hacer commit sobre el repositorio). No hay variables de entorno nuevas.
3. `npm ci` (usa el `package-lock.json` incluido, con Next 16.5.1) y `npm audit`.
4. Aplicar las migraciones pendientes con `supabase db push`. Solo se aplican las que la base aún no tiene, en orden:
   - `20261211000001_cambio_fecha_mismo_dia.sql` y `20261211000002_pedidos_empresa_desde_cotizacion.sql`, si la 5.2 todavía no se aplicó.
   - `20261214000001_atribucion_venta_propietario.sql` (nueva en 5.3).
   Ninguna borra ni reescribe pedidos, cotizaciones o comisiones.
5. Publicar el sitio (Netlify).
6. Probar en *Portal › Pedidos › Nuevo pedido*: una venta propia (sin comisión) y una atribuida a un vendedor
   (aparece en su tablero con la comisión estimada). Anular ambos pedidos de prueba después.

## Sobre `DELETE` sin `WHERE`

En la 5.2 corregida, `20261103000002_horario_lunes_viernes.sql` se editó para usar `delete from _rutas where true`.
Esa edición no llega a una base donde la migración ya se aplicó. La migración `20261214000001` vuelve a crear
`_planificar_reparto` y `_ordenar_aproximado` (que aún tenía `delete from _pend;`) con `WHERE` explícito.
Las dos líneas sin `WHERE` que siguen en `20261021000001_pedidos_domicilio.sql` pertenecen a una migración
aplicada y quedan reemplazadas por las funciones nuevas; no se editan.
