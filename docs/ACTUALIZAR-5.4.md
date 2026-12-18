# Actualizar de la etapa 5.3 a la 5.4

1. **Respaldo** de la base (Supabase › Database › Backups).
2. Reemplazar el código por el de la etapa 5.4 (o hacer commit sobre el repositorio). No hay variables de entorno nuevas.
3. `npm ci` y `npm audit`. El `package-lock.json` sube Vite de 8.3.3 a 8.4.4, dependencia de desarrollo que usan
   las pruebas, por una vulnerabilidad crítica publicada después de la 5.3. `package.json` no cambia.
4. `supabase db push` aplica solo la migración nueva:
   - `20261218000001_catalogo_productos.sql`.
   Si la 5.3 aún no se aplicó en producción, antes se aplican `20261211000001`, `20261211000002` y `20261214000001`,
   en ese orden (las aplica `db push`).
5. Publicar el sitio (Netlify).
6. Revisar en *Portal › Productos*:
   - **Los seis productos** siguen habilitados, con empresas y domicilio como antes.
   - **La categoría "Bidones"** cuenta para el mínimo.
   - **"Presentación"** está vacía en los productos existentes; se puede completar (por ejemplo, "20 L"). Es opcional.
7. Prueba recomendada:
   - Crea un producto de prueba sin canales y confirma que no aparece en el sitio.
   - Márcalo para domicilio y haz un pedido de prueba.
   - Deshabilítalo y anula el pedido.

## Cambios de comportamiento a tener presentes

- **Operación:** el editor de productos salió de *Operación* y ahora está en *Portal › Productos*.
- **Escrituras directas:** se rechazan, también las del antiguo rol de personal "admin", aunque hoy no se usa.
  Los cambios al catálogo se hacen desde el portal, y desde el editor SQL solo con las funciones `crear_producto`,
  `actualizar_producto`, `cambiar_estado_producto` y `guardar_categoria`. Esas funciones exigen la sesión de
  Mauricio, porque usan `auth.uid()`.
- **Productos nuevos:** parten sin canal, así que hay que marcar dónde se venden.
- **Stock:** un producto con control de stock no se puede pedir a domicilio por sobre lo disponible.
  Antes solo se controlaba en empresas.
