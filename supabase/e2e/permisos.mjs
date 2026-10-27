// Prueba de punta a punta: aplicación compilada (npm start) + pila Supabase local.
// Verifica permisos por URL directa y por API para visitante, cliente registrado y propietario,
// y el flujo completo de cotización formal con PDF, envío, revisión e historial.
//
// Uso: node supabase/e2e/permisos.mjs   (con las variables de supabase/e2e/levantar.sh cargadas
//      y la app corriendo en APP_URL, por defecto http://localhost:3000)
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const APP = process.env.APP_URL ?? "http://localhost:3000";
const SB = process.env.NEXT_PUBLIC_SUPABASE_URL;
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const SERVICE = process.env.E2E_SERVICE_KEY;
const PGPORT = process.env.E2E_PSQL_PORT ?? "54330";
const DIR = mkdtempSync(join(tmpdir(), "e2e-pdf-"));
const CORREO_PROPIETARIO = "propietario.prueba@example.com";
const CLAVE_PROPIETARIO = "Prueba-Propietario-2026";

let fallas = 0;
let total = 0;
function esperar(cond, msg, extra) {
  total++;
  if (cond) console.log(`OK: ${msg}`);
  else {
    fallas++;
    console.log(`FALLÓ: ${msg}${extra !== undefined ? ` → ${typeof extra === "string" ? extra : JSON.stringify(extra).slice(0, 300)}` : ""}`);
  }
}

const sql = (q) => execFileSync("psql", ["-h", "127.0.0.1", "-p", PGPORT, "-U", "postgres", "-d", "rios", "-tAc", q], { encoding: "utf8" }).trim();

function textoPdf(bytes, nombre) {
  const ruta = join(DIR, nombre);
  writeFileSync(ruta, bytes);
  return execFileSync("pdftotext", ["-layout", ruta, "-"], { encoding: "utf8" });
}

/** Navegador mínimo con cookies. */
class Navegador {
  cookies = new Map();
  async pedir(ruta, { metodo = "GET", json, cabeceras = {} } = {}) {
    const h = { ...cabeceras };
    if (this.cookies.size) h.cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ");
    if (json !== undefined) h["content-type"] = "application/json";
    const res = await fetch(APP + ruta, { method: metodo, headers: h, body: json === undefined ? undefined : JSON.stringify(json), redirect: "manual" });
    for (const c of res.headers.getSetCookie()) {
      const [par, ...attrs] = c.split(";");
      const i = par.indexOf("=");
      const nombre = par.slice(0, i).trim();
      const valor = par.slice(i + 1);
      const borrar = attrs.some((a) => /max-age=0/i.test(a)) || valor === "";
      if (borrar) this.cookies.delete(nombre);
      else this.cookies.set(nombre, valor);
    }
    return res;
  }
  async json(ruta, opciones) {
    const r = await this.pedir(ruta, opciones);
    const cuerpo = await r.json().catch(() => ({}));
    return { estado: r.status, ...cuerpo };
  }
}

async function tokenDirecto(correo, clave) {
  const r = await fetch(`${SB}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: ANON, "content-type": "application/json" }, body: JSON.stringify({ email: correo, password: clave }) });
  return (await r.json()).access_token;
}
async function rest(ruta, token, { metodo = "GET", json } = {}) {
  const r = await fetch(`${SB}/rest/v1${ruta}`, { method: metodo, headers: { apikey: ANON, authorization: `Bearer ${token}`, "content-type": "application/json" }, body: json ? JSON.stringify(json) : undefined });
  return { estado: r.status, datos: await r.json().catch(() => null) };
}

// ---------------------------------------------------------------------------
console.log("\n== Preparación: cuenta del propietario creada por el administrador y rol asignado por SQL ==");
const crear = await fetch(`${SB}/auth/v1/admin/users`, {
  method: "POST",
  headers: { apikey: SERVICE, authorization: `Bearer ${SERVICE}`, "content-type": "application/json" },
  body: JSON.stringify({ email: CORREO_PROPIETARIO, password: CLAVE_PROPIETARIO, email_confirm: true, user_metadata: { nombre: "Mauricio Ríos" } }),
});
esperar(crear.ok, "cuenta de prueba del propietario creada en Supabase Auth");
esperar(/^[0-9a-f-]{36}$/.test(sql(`select asignar_propietario('${CORREO_PROPIETARIO}', 'Mauricio Ríos')`)), "rol de propietario asignado con asignar_propietario()");

// ---------------------------------------------------------------------------
console.log("\n== 1. Visitante sin sesión ==");
const visitante = new Navegador();
for (const ruta of ["/portal", "/portal/clientes", "/portal/cotizaciones", "/portal/configuracion", "/portal/cotizaciones/00000000-0000-0000-0000-000000000001"]) {
  const r = await visitante.pedir(ruta);
  esperar([307, 308].includes(r.status) && r.headers.get("location")?.includes("/ingresar?siguiente="), `URL directa ${ruta} redirige al ingreso`, r.status);
}
for (const [metodo, ruta, json] of [
  ["GET", "/api/portal/directorio?q="],
  ["POST", "/api/portal/contactos", { canal_origen: "whatsapp", nombre_contacto: "X" }],
  ["POST", "/api/portal/cotizaciones", { empresaId: "00000000-0000-0000-0000-000000000001" }],
  ["GET", "/api/portal/cotizaciones/00000000-0000-0000-0000-000000000001/pdf"],
  ["PUT", "/api/portal/configuracion", { banco: "X" }],
]) {
  const r = await visitante.json(ruta, { metodo, json });
  esperar(r.estado === 401, `API ${metodo} ${ruta} responde 401 sin sesión`, r);
}
esperar((await rest("/cotizaciones?select=id", ANON)).datos?.length === 0, "PostgREST con clave anónima: no ve cotizaciones");
esperar((await rest("/empresas?select=id", ANON)).datos?.length === 0, "PostgREST con clave anónima: no ve clientes");
esperar((await rest("/rpc/buscar_directorio", ANON, { metodo: "POST", json: { q: "" } })).estado >= 400, "PostgREST con clave anónima: no puede buscar en el directorio");
esperar((await visitante.json("/api/cuenta/solicitudes", { metodo: "POST", json: { solicitud: { comuna: "Santiago", lineas: [{ productoId: "bid-20", cantidad: 5 }], frecuencia: "puntual" } } })).estado === 401,
  "solicitar cotización formal sin sesión responde 401");
esperar((await visitante.pedir("/cotizar")).status === 200 && (await visitante.json("/api/cotizar", { metodo: "POST", json: { comuna: "Santiago", lineas: [{ productoId: "bid-20", cantidad: 10 }], frecuencia: "puntual" } })).cotizacion?.total === 29750,
  "el cotizador público sigue entregando precios referenciales sin cuenta ($29.750 por 10 bidones, precio real de empresas)");

// ---------------------------------------------------------------------------
console.log("\n== 2. Cliente que se registra en la web ==");
const cliente = new Navegador();
let r = await cliente.json("/api/auth/registro", { metodo: "POST", json: { nombre: "Mauricio Ríos", correo: "cliente1@example.com", clave: "Cliente-Prueba-1" } });
esperar(r.ok && r.confirmarCorreo === false, "registro de cliente (declarando el nombre “Mauricio Ríos”)", r);
esperar((await cliente.pedir("/cuenta")).status === 200, "el cliente accede a /cuenta");
for (const ruta of ["/portal", "/portal/clientes", "/portal/configuracion"]) {
  esperar((await cliente.pedir(ruta)).status === 404, `cliente registrado: ${ruta} responde 404 (no revela el portal)`);
}
for (const [metodo, ruta, json] of [
  ["GET", "/api/portal/directorio?q="],
  ["POST", "/api/portal/contactos", { canal_origen: "web", nombre_contacto: "Yo" }],
  ["PUT", "/api/portal/configuracion", { banco: "Banco falso", numero_cuenta: "1" }],
]) {
  const x = await cliente.json(ruta, { metodo, json });
  esperar(x.estado === 403, `cliente registrado: API ${metodo} ${ruta} responde 403`, x);
}
r = await cliente.json("/api/auth/ingresar", { metodo: "POST", json: { correo: "cliente1@example.com", clave: "Cliente-Prueba-1", siguiente: "/portal" } });
esperar(r.ok && r.destino === "/cuenta", "al ingresar con ?siguiente=/portal, un cliente es enviado a /cuenta", r);
r = await cliente.json("/api/cuenta/solicitudes", { metodo: "POST", json: { solicitud: { comuna: "Santiago", lineas: [{ productoId: "bid-20", cantidad: 5 }], frecuencia: "puntual" } } });
esperar(r.estado === 409, "sin datos de empresa, la solicitud formal pide completar la cuenta", r);
r = await cliente.json("/api/cuenta/empresa", { metodo: "POST", json: { tipo: "empresa", rut: "76.111.111-K".replace("K", "0"), razon_social: "X", comuna: "Santiago" } });
esperar(r.estado === 400, "RUT inválido rechazado en el registro de empresa", r);
r = await cliente.json("/api/cuenta/empresa", { metodo: "POST", json: { tipo: "empresa", rut: "76.000.003-5", razon_social: "OFICINAS DEL CLIENTE SPA", correo: "compras@cliente.cl", telefono: "+56 9 2222 3333", comuna: "Providencia", direccion: "Av. Providencia 100" } });
esperar(r.ok && r.estado === "registrada", "el cliente registra su empresa", r);
r = await cliente.json("/api/cuenta/solicitudes", { metodo: "POST", json: { solicitud: { comuna: "Providencia", lineas: [{ productoId: "bid-20", cantidad: 12 }, { productoId: "dis-sob", cantidad: 1 }], frecuencia: "mensual" }, comentario: "Para la oficina del piso 3" } });
esperar(r.estado === 201, "el cliente enrolado solicita una cotización formal", r);
const tokCliente = await tokenDirecto("cliente1@example.com", "Cliente-Prueba-1");
esperar((await rest("/propietarios?select=user_id", tokCliente)).datos?.length === 0, "PostgREST como cliente: no ve propietarios");
esperar((await rest("/rpc/es_propietario", tokCliente, { metodo: "POST", json: {} })).datos === false, "PostgREST como cliente: es_propietario() = false");
esperar((await rest("/propietarios", tokCliente, { metodo: "POST", json: { user_id: "00000000-0000-0000-0000-000000000000", nombre: "Mauricio Ríos" } })).estado >= 400, "PostgREST como cliente: no puede insertarse como propietario");

// ---------------------------------------------------------------------------
console.log("\n== 3. Mauricio (propietario) ==");
const mau = new Navegador();
r = await mau.json("/api/auth/ingresar", { metodo: "POST", json: { correo: CORREO_PROPIETARIO, clave: CLAVE_PROPIETARIO, siguiente: null } });
esperar(r.ok && r.destino === "/portal", "el propietario ingresa y es enviado al portal", r);
const inicio = await mau.pedir("/portal");
esperar(inicio.status === 200 && (await inicio.text()).includes("Hola, Mauricio"), "el portal abre para el propietario");

r = await mau.json("/api/portal/contactos", { metodo: "POST", json: { tipo: "persona", canal_origen: "whatsapp", nombre_contacto: "Juan Pérez", telefono: "+56 9 1111 2222" } });
esperar(r.estado === 201, "contacto preliminar por WhatsApp (sin RUT ni correo), sin crear cuenta", r);
const idJuan = r.id;
r = await mau.json("/api/portal/contactos", { metodo: "POST", json: { tipo: "empresa", canal_origen: "telefono", razon_social: "Ñuñoa Agua Limitada", rut: "15.123.456-9", correo: "compras@nunoa.cl", comuna: "Ñuñoa", direccion: "Irarrázaval 1234" } });
esperar(r.estado === 201, "cliente con RUT con puntos y guion", r);
const idNunoa = r.id;
r = await mau.json("/api/portal/contactos", { metodo: "POST", json: { canal_origen: "correo", razon_social: "DUPLICADA", rut: "151234569" } });
esperar(r.estado === 409 && r.existente?.id === idNunoa, "no duplica por RUT (el mismo RUT sin puntos ni guion)", r);
r = await mau.json("/api/portal/contactos", { metodo: "POST", json: { canal_origen: "correo", razon_social: "RUT MALO", rut: "15.123.456-1" } });
esperar(r.estado === 400, "RUT con dígito verificador incorrecto rechazado", r);
const contactoCount = sql("select count(*) from auth.users");
esperar(contactoCount === "2", "crear contactos no crea cuentas de acceso (solo existen el cliente y el propietario)", contactoCount);

for (const [q, esperado, msg] of [
  ["15.123.456-9", "Ñuñoa Agua Limitada", "RUT con puntos y guion"],
  ["151234569", "Ñuñoa Agua Limitada", "RUT sin puntos ni guion"],
  ["15123456", "Ñuñoa Agua Limitada", "RUT sin dígito verificador"],
  ["nunoa", "Ñuñoa Agua Limitada", "razón social sin tildes"],
  ["juan perez", "Juan Pérez", "nombre sin tildes"],
  ["76.000.003", "OFICINAS DEL CLIENTE SPA", "cliente enrolado por RUT parcial"],
]) {
  const b = await mau.json(`/api/portal/directorio?q=${encodeURIComponent(q)}`);
  const n = b.resultados?.map((x) => x.razon_social ?? x.nombre_contacto) ?? [];
  esperar(n.length === 1 && n[0] === esperado, `búsqueda por ${msg} (“${q}”)`, n);
}
const enr = await mau.json(`/api/portal/directorio?q=76000003`);
esperar(enr.resultados?.[0]?.enrolado === true && (await mau.json(`/api/portal/directorio?q=Juan`)).resultados?.[0]?.enrolado === false, "distingue cliente enrolado de contacto no enrolado");
const ficha = await mau.pedir(`/portal/clientes/${idJuan}`);
const fichaHtml = await ficha.text();
esperar(ficha.status === 200 && fichaHtml.includes("Datos incompletos") && fichaHtml.includes("correo"), "la ficha muestra qué datos faltan");

// Borrador
r = await mau.json("/api/portal/cotizaciones", { metodo: "POST", json: { empresaId: idNunoa } });
esperar(r.estado === 201, "nuevo borrador para el cliente", r);
const idCot = r.id;
r = await mau.json(`/api/portal/cotizaciones/${idCot}`, { metodo: "PUT", json: { borrador: { lineas: [{ productoId: "bid-20", cantidad: 10 }], comuna: "Ñuñoa", total: 1 } } });
esperar(r.estado === 400, "el borrador no acepta montos enviados por el navegador", r);
r = await mau.json(`/api/portal/cotizaciones/${idCot}`, { metodo: "PUT", json: { borrador: { lineas: [{ productoId: "bid-20", cantidad: 40, precioUnitarioNeto: 2500, descuentoPorcentaje: 5 }, { productoId: "dis-sob", cantidad: 1 }], comuna: "Ñuñoa", direccion: "Irarrázaval 1234", observaciones: "Entregar por bodega." } } });
esperar(r.ok && r.calculo?.cotizacion?.total === 142_800, "el servidor calcula neto, descuento e IVA con el motor (total $142.800)", r.calculo?.cotizacion?.total ?? r);
esperar(r.faltantes?.paraEmitir?.length === 0 && r.faltantes?.recomendados?.includes("Giro") && !r.faltantes?.recomendados?.some((x) => x.includes("bancarios")),
  "informa datos recomendados faltantes del cliente (los datos bancarios ya están configurados)", r.faltantes);
let pdf = await mau.pedir(`/api/portal/cotizaciones/${idCot}/pdf`);
let txt = textoPdf(Buffer.from(await pdf.arrayBuffer()), "borrador.pdf");
esperar(pdf.status === 200 && pdf.headers.get("content-type") === "application/pdf" && /BORRADOR/.test(txt) && !/N° COT-/.test(txt), "vista previa del borrador en PDF, marcada como borrador y sin folio");
r = await mau.json(`/api/portal/cotizaciones/${idCot}/emitir`, { metodo: "POST", json: { confirmar: true } });
esperar(r.estado === 422 && /demostraci/i.test(r.error), "no se emite con un precio de demostración (dispensador)", r);
r = await mau.json(`/api/portal/cotizaciones/${idCot}`, { metodo: "PUT", json: { borrador: { lineas: [{ productoId: "bid-20", cantidad: 40, precioUnitarioNeto: 2500, descuentoPorcentaje: 5 }, { productoId: "dis-sob", cantidad: 1, precioUnitarioNeto: 30000 }], comuna: "Ñuñoa", direccion: "Irarrázaval 1234", observaciones: "Entregar por bodega." } } });
esperar(r.calculo?.cotizacion?.total === 148_750, "con precio acordado para el dispensador, total $148.750", r.calculo?.cotizacion?.total);
r = await mau.json(`/api/portal/cotizaciones/${idCot}/emitir`, { metodo: "POST", json: {} });
esperar(r.estado === 400, "emitir exige confirmación explícita", r);
r = await mau.json(`/api/portal/cotizaciones/${idCot}/emitir`, { metodo: "POST", json: { confirmar: true } });
esperar(r.ok && /^COT-\d{4}-\d{6}$/.test(r.folio), `emitida con folio ${r.folio}`, r);
const folio = r.folio;
r = await mau.json(`/api/portal/cotizaciones/${idCot}`, { metodo: "PUT", json: { borrador: { lineas: [], comuna: "Ñuñoa" } } });
esperar(r.estado === 409, "una cotización emitida no se puede editar", r);

pdf = await mau.pedir(`/api/portal/cotizaciones/${idCot}/pdf?descargar=1`);
txt = textoPdf(Buffer.from(await pdf.arrayBuffer()), "emitida.pdf");
esperar(/attachment; filename="Cotizacion-COT-/.test(pdf.headers.get("content-disposition") ?? ""), "descarga con nombre de archivo del folio");
esperar(pdf.headers.get("cache-control")?.includes("no-store"), "el PDF no se guarda en cachés compartidas");
for (const t of ["COTIZACIÓN", folio, "AGUA PURIFICADA RIOS DE", "77.169.576-0", "Ñuñoa Agua Limitada", "15.123.456-9", "Bidón 20 litros", "$2.500", "$30.000", "$148.750", "No es una factura"]) {
  esperar(txt.includes(t), `el PDF emitido contiene “${t}”`);
}
esperar(/Datos para transferencia/.test(txt) && txt.includes("BancoEstado") && txt.includes("5070112215") && txt.includes("77.169.576-0"),
  "el PDF muestra los datos bancarios reales configurados (BancoEstado, cuenta corriente 5070112215)");

// Copia inmutable: cambiar catálogo y cliente no altera lo emitido
sql("update productos set precio_neto = 9990 where sku = 'BID-20'");
sql(`update empresas set razon_social = 'NOMBRE CAMBIADO' where id = '${idNunoa}'`);
txt = textoPdf(Buffer.from(await (await mau.pedir(`/api/portal/cotizaciones/${idCot}/pdf`)).arrayBuffer()), "emitida2.pdf");
esperar(txt.includes("Ñuñoa Agua Limitada") && txt.includes("$148.750") && !txt.includes("NOMBRE CAMBIADO") && !txt.includes("$9.990"), "cambios posteriores en catálogo o cliente no alteran el PDF emitido");
sql("update productos set precio_neto = 2500 where sku = 'BID-20'");
sql(`update empresas set razon_social = 'Ñuñoa Agua Limitada' where id = '${idNunoa}'`);

// Envío
await mau.json(`/api/portal/cotizaciones/${idCot}/eventos`, { metodo: "POST", json: { tipo: "whatsapp_abierto" } });
esperar(sql(`select estado from cotizaciones where id = '${idCot}'`) === "emitida", "abrir WhatsApp o descargar no la marca como enviada");
r = await mau.json(`/api/portal/cotizaciones/${idCot}/correo`, { metodo: "POST", json: { para: "compras@nunoa.cl", asunto: "Cotización", mensaje: "Adjunto", confirmar: true } });
esperar(r.estado === 503 || r.estado === 502, `correo sin proveedor operativo responde ${r.estado} y no se marca enviada`, r);
esperar(sql(`select estado from cotizaciones where id = '${idCot}'`) === "emitida", "tras un correo no enviado, sigue como emitida");
if (r.estado === 502) esperar(sql(`select count(*) from eventos_cotizacion where cotizacion_id = '${idCot}' and tipo = 'correo_fallido'`) === "1", "el intento fallido de correo queda en el historial");
r = await mau.json(`/api/portal/cotizaciones/${idCot}/estado`, { metodo: "POST", json: { estado: "enviada", canal: "whatsapp" } });
esperar(r.estado === 400, "marcar enviada sin confirmación es rechazado", r);
r = await mau.json(`/api/portal/cotizaciones/${idCot}/estado`, { metodo: "POST", json: { estado: "enviada", canal: "whatsapp", confirmado: true, nota: "Enviada por WhatsApp" } });
esperar(r.ok && sql(`select estado from cotizaciones where id = '${idCot}'`) === "enviada", "envío confirmado por Mauricio: estado enviada");

// Revisión
r = await mau.json(`/api/portal/cotizaciones/${idCot}/revision`, { metodo: "POST" });
esperar(r.estado === 201 && r.revision === 2, "corregir crea la revisión 2", r);
const idRev = r.id;
r = await mau.json(`/api/portal/cotizaciones/${idRev}`, { metodo: "PUT", json: { borrador: { lineas: [{ productoId: "bid-20", cantidad: 50, precioUnitarioNeto: 2500, descuentoPorcentaje: 5 }, { productoId: "dis-sob", cantidad: 1, precioUnitarioNeto: 30000 }], comuna: "Ñuñoa", direccion: "Irarrázaval 1234" } } });
r = await mau.json(`/api/portal/cotizaciones/${idRev}/emitir`, { metodo: "POST", json: { confirmar: true } });
esperar(r.ok && r.folio === folio && r.revision === 2, `revisión emitida con el mismo folio ${folio} rev. 2`, r);
esperar(sql(`select estado from cotizaciones where id = '${idCot}'`) === "reemplazada", "la revisión 1 queda reemplazada y se conserva");
txt = textoPdf(Buffer.from(await (await mau.pedir(`/api/portal/cotizaciones/${idCot}/pdf`)).arrayBuffer()), "rev1.pdf");
esperar(txt.includes("$148.750"), "el PDF de la revisión 1 sigue disponible con sus montos originales");
const eventos = sql(`select string_agg(tipo, ',' order by id) from eventos_cotizacion where cotizacion_id = '${idCot}'`);
esperar(["creada", "editada", "pdf_previsualizado", "emitida", "pdf_descargado", "whatsapp_abierto", "envio_confirmado", "revision_creada"].every((t) => eventos.includes(t)), "el historial distingue edición, emisión, descarga, WhatsApp abierto y envío confirmado", eventos);
const actores = sql(`select count(distinct actor) || '/' || bool_and(actor = (select user_id from propietarios)) from eventos_cotizacion where cotizacion_id = '${idCot}'`);
esperar(actores === "1/true", "cada evento registra que lo hizo el propietario", actores);

// Solicitud web y vínculo
const sol = await mau.pedir("/portal/solicitudes");
esperar(sol.status === 200 && (await sol.text()).includes("OFICINAS DEL CLIENTE SPA"), "el propietario ve la solicitud formal del cliente web");

// ---------------------------------------------------------------------------
console.log("\n== 4. Otro usuario intenta apropiarse de un cliente ==");
const intruso = new Navegador();
await intruso.json("/api/auth/registro", { metodo: "POST", json: { nombre: "Intruso", correo: "intruso@example.com", clave: "Intruso-Prueba-1" } });
r = await intruso.json("/api/cuenta/empresa", { metodo: "POST", json: { tipo: "empresa", rut: "15123456-9", razon_social: "ME APROPIO" } });
esperar(r.ok && r.estado === "vinculo_pendiente", "registrarse con el RUT de un cliente existente queda pendiente de vínculo", r);
const tokIntruso = await tokenDirecto("intruso@example.com", "Intruso-Prueba-1");
esperar((await rest("/empresas?select=id", tokIntruso)).datos?.length === 0, "el intruso no ve la empresa cuyo RUT declaró");
esperar((await rest(`/cotizaciones?select=id,total&empresa_id=eq.${idNunoa}`, tokIntruso)).datos?.length === 0, "el intruso no ve sus cotizaciones");

console.log("\n== 5. El cliente no accede a cotizaciones ni documentos (URL directa y API) ==");
for (const ruta of [`/portal/cotizaciones/${idCot}`, `/portal/clientes/${idNunoa}`]) {
  esperar((await cliente.pedir(ruta)).status === 404, `cliente: ${ruta} responde 404`);
}
for (const [metodo, ruta, json] of [
  ["GET", `/api/portal/cotizaciones/${idCot}/pdf`],
  ["GET", `/api/portal/cotizaciones/${idCot}/pdf?descargar=1`],
  ["POST", `/api/portal/cotizaciones/${idCot}/estado`, { estado: "aceptada" }],
  ["POST", `/api/portal/cotizaciones/${idCot}/revision`],
  ["PUT", `/api/portal/cotizaciones/${idRev}`, { borrador: { lineas: [] } }],
  ["POST", `/api/portal/cotizaciones`, { empresaId: idNunoa }],
  ["POST", `/api/portal/contactos/${idNunoa}/vincular`, { correo: "cliente1@example.com" }],
]) {
  const x = await cliente.json(ruta, { metodo, json });
  esperar(x.estado === 403, `cliente: ${metodo} ${ruta.replace(/[0-9a-f-]{36}/g, ":id")} responde 403`, x);
}
for (const tabla of ["cotizaciones", "eventos_cotizacion", "configuracion_cotizacion", "solicitudes_vinculo"]) {
  const x = await rest(`/${tabla}?select=*`, tokCliente);
  esperar(Array.isArray(x.datos) && x.datos.length === 0, `PostgREST como cliente: ${tabla} vacía para él`, x.datos);
}
const otras = await rest("/empresas?select=razon_social", tokCliente);
esperar(otras.datos?.length === 1 && otras.datos[0].razon_social === "OFICINAS DEL CLIENTE SPA", "PostgREST como cliente: solo ve su propia empresa");
esperar((await rest("/rpc/emitir_cotizacion", tokCliente, { metodo: "POST", json: { p_id: idRev, p_snapshot: {}, p_totales: {}, p_fecha_emision: "2026-01-01", p_valida_hasta: "2026-01-01" } })).estado >= 400, "PostgREST como cliente: no puede emitir");
await rest(`/cotizaciones?id=eq.${idRev}`, tokCliente, { metodo: "PATCH", json: { estado: "aceptada" } });
esperar(sql(`select estado from cotizaciones where id = '${idRev}'`) === "emitida", "PostgREST como cliente: un PATCH directo no cambia el estado");

// Sesión cerrada
await mau.json("/api/auth/salir", { metodo: "POST" });
esperar((await mau.json("/api/portal/directorio?q=")).estado === 401, "tras cerrar sesión, la API del portal vuelve a exigir ingreso");

console.log(`\n${total - fallas}/${total} verificaciones correctas`);
process.exit(fallas ? 1 : 0);
