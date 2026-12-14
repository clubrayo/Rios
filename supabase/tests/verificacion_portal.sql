-- =====================================================================
-- 4. Portal privado del propietario (Etapa 3)
--    Se incluye desde verificacion.sql (misma sesión y funciones auxiliares).
-- =====================================================================
reset role;
select set_config('request.jwt.claim.sub', '', false);
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000aa', 'mauricio@demo.cl'),
  ('00000000-0000-0000-0000-0000000000cc', 'nuevo@demo.cl'),
  ('00000000-0000-0000-0000-0000000000c2', 'nuevo2@demo.cl'),
  ('00000000-0000-0000-0000-0000000000dd', 'intruso@demo.cl');

create or replace function pg_temp.como(uid text) returns void language sql as $$
  select set_config('request.jwt.claim.sub', uid, false);
$$;

-- ---------- 4.1 Asignación del rol de propietario ----------
select pg_temp.esperar(asignar_propietario('MAURICIO@demo.cl', 'Mauricio Ríos') = '00000000-0000-0000-0000-0000000000aa',
  'el administrador de la base asigna el rol de propietario por correo');
select pg_temp.falla($$select asignar_propietario('no-existe@demo.cl', 'x')$$, 'no se asigna el rol a un correo sin cuenta');

set role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000000dd');
select pg_temp.falla($$insert into propietarios (user_id, nombre) values ('00000000-0000-0000-0000-0000000000dd', 'Mauricio Ríos')$$,
  'nadie puede declararse propietario insertando su nombre');
select pg_temp.falla($$select asignar_propietario('intruso@demo.cl', 'Mauricio Ríos')$$,
  'un usuario registrado no puede ejecutar asignar_propietario');
select pg_temp.esperar(not es_propietario(), 'un usuario registrado no es propietario');
select pg_temp.esperar((select count(*) from propietarios) = 0, 'un usuario registrado no ve quiénes son propietarios');

-- ---------- 4.2 Registro web de clientes ----------
select pg_temp.como('00000000-0000-0000-0000-0000000000cc');
select pg_temp.esperar(registrar_cliente_web('{"tipo":"empresa","rut":"76.000.003-5","razon_social":"NUEVA EMPRESA SPA","correo":"compras@nueva.cl","comuna":"Santiago"}') = 'registrada',
  'un cliente nuevo se registra con su RUT (con puntos y guion)');
select pg_temp.esperar((select rut from empresas) = '76000003-5' and (select canal_origen from empresas) = 'web',
  'el RUT queda normalizado y el canal de origen es web');
select pg_temp.esperar((select count(*) from miembros_empresa where user_id = '00000000-0000-0000-0000-0000000000cc') = 1,
  'el cliente queda enrolado como titular de su empresa');
select pg_temp.falla($$select registrar_cliente_web('{"rut":"76000004-3","razon_social":"OTRA"}')$$,
  'una cuenta no puede registrar una segunda empresa');
select pg_temp.esperar(not es_propietario(), 'registrarse no otorga acceso al portal');

select pg_temp.como('00000000-0000-0000-0000-0000000000dd');
select pg_temp.falla($$select registrar_cliente_web('{"rut":"76000004-4","razon_social":"X"}')$$, 'se rechaza un RUT inválido');
select pg_temp.esperar(registrar_cliente_web('{"rut":"76000001-9","razon_social":"SOY LA EMPRESA A"}') = 'vinculo_pendiente',
  'registrarse con el RUT de un cliente existente no duplica la empresa: queda como vínculo pendiente');
select pg_temp.esperar((select count(*) from empresas) = 0, 'quien declara un RUT ajeno no obtiene acceso a esa empresa');
select pg_temp.esperar((select count(*) from solicitudes_vinculo) = 1, 'el usuario ve solo su propia solicitud de vínculo');

-- ---------- 4.3 Directorio y búsqueda (propietario) ----------
select pg_temp.como('00000000-0000-0000-0000-0000000000aa');
select pg_temp.esperar(es_propietario(), 'Mauricio es propietario');
select pg_temp.esperar((select count(*) from empresas) = 3, 'el propietario ve todo el directorio');

insert into empresas (id, tipo, nombre_contacto, telefono, canal_origen)
  values ('eeeeeeee-0000-0000-0000-000000000001', 'persona', 'Juan Pérez', '+56 9 1111 2222', 'whatsapp');
select pg_temp.esperar((select creado_por from empresas where id = 'eeeeeeee-0000-0000-0000-000000000001') = '00000000-0000-0000-0000-0000000000aa',
  'contacto preliminar sin RUT ni correo registrado por WhatsApp, con su autor');
insert into empresas (id, tipo, razon_social, rut, canal_origen)
  values ('eeeeeeee-0000-0000-0000-000000000002', 'empresa', 'Ñuñoa Agua Limitada', '15123456-9', 'telefono');
select pg_temp.falla($$insert into empresas (razon_social, rut, canal_origen) values ('DUPLICADA', '15123456-9', 'correo')$$,
  'no se puede duplicar un cliente por RUT');
select pg_temp.falla($$insert into empresas (razon_social, rut) values ('RUT MALO', '15123456-1')$$, 'se rechaza un RUT con dígito verificador incorrecto');
select pg_temp.falla($$insert into empresas (razon_social, rut) values ('SIN NORMALIZAR', '15.123.456-9')$$, 'el RUT se guarda solo normalizado');
select pg_temp.falla($$insert into empresas (tipo, canal_origen) values ('persona', 'whatsapp')$$, 'un contacto necesita al menos nombre o razón social');
select pg_temp.falla($$insert into empresas (nombre_contacto, canal_origen) values ('X', 'fax')$$, 'el canal de origen debe ser whatsapp, correo, teléfono o web');

select pg_temp.esperar((select count(*) from buscar_directorio('76.000.001-9')) = 1, 'búsqueda por RUT con puntos y guion');
select pg_temp.esperar((select count(*) from buscar_directorio('760000019')) = 1, 'búsqueda por RUT sin puntos ni guion');
select pg_temp.esperar((select count(*) from buscar_directorio('76000001')) = 1, 'búsqueda por RUT sin dígito verificador');
select pg_temp.esperar((select count(*) from buscar_directorio('76000')) = 3, 'búsqueda por inicio de RUT');
select pg_temp.esperar((select razon_social from buscar_directorio('15.123.456-9')) = 'Ñuñoa Agua Limitada', 'búsqueda por RUT de persona jurídica');
select pg_temp.esperar((select count(*) from buscar_directorio('nunoa')) = 1, 'búsqueda por razón social sin tildes');
select pg_temp.esperar((select count(*) from buscar_directorio('PÉREZ')) = 1, 'búsqueda por nombre con tildes y mayúsculas');
select pg_temp.esperar((select count(*) from buscar_directorio('100%')) = 0, 'los comodines % y _ se tratan como texto');
select pg_temp.esperar((select enrolado from buscar_directorio('76000003')) and not (select enrolado from buscar_directorio('Juan')),
  'la búsqueda distingue cliente enrolado de contacto no enrolado');

-- Vínculo de un contacto previo que luego se registra en la web
insert into empresas (id, tipo, razon_social, rut, canal_origen)
  values ('eeeeeeee-0000-0000-0000-000000000003', 'empresa', 'CLIENTE TELEFONICO SPA', '9876543-3', 'telefono');
insert into cotizaciones (id, empresa_id, borrador) values ('c0000000-0000-0000-0000-0000000000e3', 'eeeeeeee-0000-0000-0000-000000000003', '{}');
select pg_temp.como('00000000-0000-0000-0000-0000000000c2');
select pg_temp.esperar(registrar_cliente_web('{"rut":"9.876.543-3","razon_social":"CLIENTE TELEFONICO SPA"}') = 'vinculo_pendiente',
  'un contacto previo que se registra queda pendiente de vínculo');
select pg_temp.como('00000000-0000-0000-0000-0000000000aa');
select resolver_vinculo((select id from solicitudes_vinculo where user_id = '00000000-0000-0000-0000-0000000000c2'), true);
select resolver_vinculo((select id from solicitudes_vinculo where user_id = '00000000-0000-0000-0000-0000000000dd'), false);
select pg_temp.esperar((select count(*) from cotizaciones where empresa_id = 'eeeeeeee-0000-0000-0000-000000000003') = 1,
  'al vincular se conserva el historial de cotizaciones del contacto');
select pg_temp.como('00000000-0000-0000-0000-0000000000c2');
select pg_temp.esperar((select id from empresas) = 'eeeeeeee-0000-0000-0000-000000000003', 'tras la aprobación, el cliente ve su empresa');
select pg_temp.esperar((select count(*) from cotizaciones) = 0, 'el cliente vinculado no accede a las cotizaciones internas');
select pg_temp.como('00000000-0000-0000-0000-0000000000dd');
select pg_temp.esperar((select count(*) from empresas) = 0, 'el vínculo rechazado no da acceso');
select pg_temp.falla($$select resolver_vinculo((select id from solicitudes_vinculo limit 1), true)$$, 'un usuario no puede aprobar su propio vínculo');

-- ---------- 4.4 Cotizaciones formales: borrador, emisión, envío y revisión ----------
select pg_temp.como('00000000-0000-0000-0000-0000000000aa');
insert into cotizaciones (id, empresa_id, borrador)
  values ('c0000000-0000-0000-0000-0000000000f1', 'eeeeeeee-0000-0000-0000-000000000001', '{"lineas":[]}');
select pg_temp.esperar((select creado_por from cotizaciones where id = 'c0000000-0000-0000-0000-0000000000f1') = '00000000-0000-0000-0000-0000000000aa'
  and (select folio from cotizaciones where id = 'c0000000-0000-0000-0000-0000000000f1') is null,
  'el borrador registra a su autor y aún no tiene folio');
update cotizaciones set borrador = '{"lineas":[{"productoId":"x","cantidad":10}]}' where id = 'c0000000-0000-0000-0000-0000000000f1';
select pg_temp.esperar((select array_agg(tipo order by id) from eventos_cotizacion where cotizacion_id = 'c0000000-0000-0000-0000-0000000000f1') = '{creada,editada}',
  'el historial registra creación y edición');
select pg_temp.esperar((select bool_and(actor = '00000000-0000-0000-0000-0000000000aa') from eventos_cotizacion where cotizacion_id = 'c0000000-0000-0000-0000-0000000000f1'),
  'cada evento guarda quién lo realizó');
select pg_temp.falla($$update cotizaciones set estado = 'emitida' where id = 'c0000000-0000-0000-0000-0000000000f1'$$,
  'no se puede emitir saltándose emitir_cotizacion()');
select pg_temp.falla($$update cotizaciones set folio = 'COT-FALSO' where id = 'c0000000-0000-0000-0000-0000000000f1'$$, 'el folio no se puede escribir a mano');

select pg_temp.falla($$select emitir_cotizacion('c0000000-0000-0000-0000-0000000000f1', '{}', '{"subtotalNeto":26500,"descuentoNeto":0,"despachoNeto":0,"netoAfecto":26500,"tasaIva":0.19,"iva":5035,"total":1}', current_date, current_date + 15)$$,
  'la emisión rechaza totales incoherentes');
select emitir_cotizacion('c0000000-0000-0000-0000-0000000000f1', '{"emisor":{"rut":"77169576-0"}}',
  '{"subtotalNeto":26500,"descuentoNeto":0,"despachoNeto":0,"netoAfecto":26500,"tasaIva":0.19,"iva":5035,"total":31535}',
  current_date, current_date + 15);
select pg_temp.esperar((select folio ~ '^COT-\d{4}-\d{6}$' and estado = 'emitida' and emitida_por = '00000000-0000-0000-0000-0000000000aa'
  and snapshot ->> 'folio' = folio and total = 31535 from cotizaciones where id = 'c0000000-0000-0000-0000-0000000000f1'),
  'la emisión asigna folio único, guarda la copia inmutable y el autor');
select pg_temp.falla($$select emitir_cotizacion('c0000000-0000-0000-0000-0000000000f1', '{}', '{}', current_date, current_date)$$, 'no se emite dos veces');
select pg_temp.falla($$update cotizaciones set total = 1, iva = 0, neto_afecto = 1, subtotal_neto = 1 where id = 'c0000000-0000-0000-0000-0000000000f1'$$,
  'los montos emitidos no se pueden editar');
select pg_temp.falla($$update cotizaciones set borrador = '{}' where id = 'c0000000-0000-0000-0000-0000000000f1'$$, 'el contenido emitido no se puede editar');
select pg_temp.falla($$update cotizaciones set snapshot = '{"emisor":{}}' where id = 'c0000000-0000-0000-0000-0000000000f1'$$, 'la copia emitida no se puede alterar');
delete from cotizaciones where id = 'c0000000-0000-0000-0000-0000000000f1';
delete from eventos_cotizacion where true;
select pg_temp.esperar(exists (select 1 from cotizaciones where id = 'c0000000-0000-0000-0000-0000000000f1')
  and (select count(*) from eventos_cotizacion) > 0, 'el propietario no puede borrar cotizaciones ni historial por la API');
reset role;
select pg_temp.falla($$delete from cotizaciones where id = 'c0000000-0000-0000-0000-0000000000f1'$$, 'ni un administrador de la base puede borrar una cotización');
select pg_temp.falla($$delete from eventos_cotizacion where true$$, 'ni un administrador de la base puede borrar el historial');
set role authenticated;

insert into eventos_cotizacion (cotizacion_id, tipo, detalle) values ('c0000000-0000-0000-0000-0000000000f1', 'pdf_descargado', '{}');
insert into eventos_cotizacion (cotizacion_id, tipo, detalle) values ('c0000000-0000-0000-0000-0000000000f1', 'whatsapp_abierto', '{}');
select pg_temp.esperar((select estado from cotizaciones where id = 'c0000000-0000-0000-0000-0000000000f1') = 'emitida',
  'descargar el PDF o abrir WhatsApp no marca la cotización como enviada');
select pg_temp.falla($$select cambiar_estado_cotizacion('c0000000-0000-0000-0000-0000000000f1', 'enviada', '{"canal":"whatsapp"}')$$,
  'marcar como enviada exige confirmación explícita');
select cambiar_estado_cotizacion('c0000000-0000-0000-0000-0000000000f1', 'enviada', '{"canal":"whatsapp","confirmado":true,"nota":"Enviada al +56911112222"}');
select pg_temp.esperar((select estado = 'enviada' and enviada_en is not null from cotizaciones where id = 'c0000000-0000-0000-0000-0000000000f1')
  and exists (select 1 from eventos_cotizacion where cotizacion_id = 'c0000000-0000-0000-0000-0000000000f1' and tipo = 'envio_confirmado' and detalle ->> 'canal' = 'whatsapp'),
  'el envío confirmado queda registrado con su canal');

-- Revisión
select pg_temp.esperar((select revision = 2 and estado = 'borrador' and folio = (select folio from cotizaciones where id = 'c0000000-0000-0000-0000-0000000000f1')
  from crear_revision('c0000000-0000-0000-0000-0000000000f1')), 'corregir crea la revisión 2 con el mismo folio');
select pg_temp.falla($$select crear_revision('c0000000-0000-0000-0000-0000000000f1')$$, 'solo puede haber una revisión en borrador por folio');
select pg_temp.esperar((select estado from cotizaciones where id = 'c0000000-0000-0000-0000-0000000000f1') = 'enviada',
  'la revisión anterior sigue vigente mientras la nueva no se emita');
select emitir_cotizacion((select id from cotizaciones where revision = 2 and revision_de = 'c0000000-0000-0000-0000-0000000000f1'), '{}',
  '{"subtotalNeto":53000,"descuentoNeto":0,"despachoNeto":0,"netoAfecto":53000,"tasaIva":0.19,"iva":10070,"total":63070}',
  current_date, current_date + 15);
select pg_temp.esperar((select estado from cotizaciones where id = 'c0000000-0000-0000-0000-0000000000f1') = 'reemplazada'
  and (select estado from cotizaciones where revision_de = 'c0000000-0000-0000-0000-0000000000f1') = 'emitida',
  'al emitir la revisión, la anterior queda reemplazada y se conserva');
select pg_temp.falla($$select cambiar_estado_cotizacion('c0000000-0000-0000-0000-0000000000f1', 'aceptada')$$, 'una revisión reemplazada no se puede aceptar');
select cambiar_estado_cotizacion((select id from cotizaciones where revision_de = 'c0000000-0000-0000-0000-0000000000f1'), 'aceptada');
select pg_temp.falla($$select crear_revision((select id from cotizaciones where revision_de = 'c0000000-0000-0000-0000-0000000000f1'))$$,
  'una cotización aceptada no se corrige');

-- Vencimiento
insert into cotizaciones (id, empresa_id, borrador) values ('c0000000-0000-0000-0000-0000000000f2', 'eeeeeeee-0000-0000-0000-000000000002', '{}');
select emitir_cotizacion('c0000000-0000-0000-0000-0000000000f2', '{}',
  '{"subtotalNeto":1000,"descuentoNeto":0,"despachoNeto":0,"netoAfecto":1000,"tasaIva":0.19,"iva":190,"total":1190}', '2026-01-01', '2026-01-16');
select pg_temp.esperar(marcar_cotizaciones_vencidas() >= 1, 'marcar_cotizaciones_vencidas() informa las cotizaciones vencidas');
select pg_temp.esperar((select estado from cotizaciones where id = 'c0000000-0000-0000-0000-0000000000f2') = 'vencida'
  and (select estado from cotizaciones where id = 'c0000000-0000-0000-0000-00000000000a') = 'emitida',
  'solo pasan a vencidas las que terminaron su vigencia');

-- Configuración de la cotización (datos bancarios) solo para el propietario
update configuracion_cotizacion set banco = 'Banco de prueba', rut_titular = '77169576-0';
select pg_temp.falla($$update configuracion_cotizacion set rut_titular = '77.169.576-0'$$, 'el RUT del titular se valida');

-- ---------- 4.5 Aislamiento: clientes, staff y visitantes ----------
select pg_temp.como('00000000-0000-0000-0000-00000000000a'); -- cliente A
select pg_temp.esperar((select count(*) from cotizaciones) = 0 and (select count(*) from eventos_cotizacion) = 0,
  'un cliente no ve cotizaciones ni su historial');
select pg_temp.esperar((select count(*) from buscar_directorio('')) = 1, 'un cliente que llama a la búsqueda solo obtiene su propia empresa');
select pg_temp.esperar((select count(*) from buscar_directorio('Juan')) = 0, 'un cliente no encuentra contactos ajenos');
select pg_temp.esperar((select count(*) from configuracion_cotizacion) = 0, 'un cliente no ve los datos bancarios configurados');
select pg_temp.esperar((select count(*) from solicitudes_vinculo) = 0, 'un cliente no ve solicitudes de vínculo ajenas');
select pg_temp.falla($$select emitir_cotizacion('c0000000-0000-0000-0000-0000000000f2', '{}', '{}', current_date, current_date)$$, 'un cliente no puede emitir');
select pg_temp.falla($$select crear_revision('c0000000-0000-0000-0000-00000000000a')$$, 'un cliente no puede crear revisiones');
select pg_temp.falla($$select cambiar_estado_cotizacion('c0000000-0000-0000-0000-00000000000a', 'aceptada')$$, 'un cliente no puede aceptar cotizaciones por la API');
select pg_temp.falla($$select vincular_cuenta('bbbbbbbb-0000-0000-0000-000000000002', 'cliente-a@demo.cl')$$, 'un cliente no puede vincularse a otra empresa');
select pg_temp.falla($$insert into cotizaciones (empresa_id, borrador) values ('aaaaaaaa-0000-0000-0000-000000000001', '{}')$$, 'un cliente no puede crear cotizaciones');
select pg_temp.falla($$insert into eventos_cotizacion (cotizacion_id, tipo) values ('c0000000-0000-0000-0000-00000000000a', 'envio_confirmado')$$,
  'un cliente no puede escribir en el historial');
update empresas set credito_autorizado = true, razon_social = 'HACKEADA' where true;
select pg_temp.esperar((select razon_social from empresas) = 'EMPRESA DEMO A SPA', 'un cliente no puede editar los datos de su empresa por la API');

select pg_temp.como('00000000-0000-0000-0000-0000000000cc'); -- cliente nuevo
insert into solicitudes_cotizacion (empresa_id, datos) select id, '{"lineas":[{"productoId":"bid-20","cantidad":10}]}' from empresas;
select pg_temp.esperar((select count(*) from solicitudes_cotizacion) = 1, 'un cliente enrolado puede solicitar una cotización formal');
select pg_temp.falla($$insert into solicitudes_cotizacion (empresa_id, datos) values ('aaaaaaaa-0000-0000-0000-000000000001', '{}')$$,
  'un cliente no puede solicitar a nombre de otra empresa');
select pg_temp.falla($$insert into solicitudes_cotizacion (empresa_id, datos, estado) select id, '{}', 'atendida' from empresas$$,
  'un cliente no puede crear solicitudes ya atendidas');
select pg_temp.como('00000000-0000-0000-0000-00000000000a');
select pg_temp.esperar((select count(*) from solicitudes_cotizacion) = 0, 'un cliente no ve solicitudes de otros');

select pg_temp.como('00000000-0000-0000-0000-0000000000ad'); -- staff administrador, no propietario
select pg_temp.esperar((select count(*) from cotizaciones) = 0, 'el staff que no es propietario no ve cotizaciones');
select pg_temp.falla($$select marcar_cotizaciones_vencidas()$$, 'el staff que no es propietario no gestiona cotizaciones');

reset role;
set role anon;
select pg_temp.como('');
select pg_temp.esperar((select count(*) from cotizaciones) + (select count(*) from eventos_cotizacion)
  + (select count(*) from solicitudes_cotizacion) + (select count(*) from solicitudes_vinculo)
  + (select count(*) from configuracion_cotizacion) + (select count(*) from propietarios) = 0,
  'un visitante no ve cotizaciones, historial, solicitudes, configuración ni propietarios');
select pg_temp.falla($$select * from buscar_directorio('')$$, 'un visitante no puede ejecutar la búsqueda');
select pg_temp.falla($$select registrar_cliente_web('{"rut":"76000005-1","razon_social":"X"}')$$, 'un visitante no puede registrar empresas sin cuenta');
select pg_temp.falla($$select emitir_cotizacion('c0000000-0000-0000-0000-0000000000f2', '{}', '{}', current_date, current_date)$$, 'un visitante no puede emitir');
reset role;
