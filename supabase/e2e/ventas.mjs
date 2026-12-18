// Prueba de punta a punta de la Etapa 5: vendedores, atribución, comisiones y calendario de
// lunes a viernes. Se ejecuta después de permisos.mjs y pedidos.mjs (usa la cuenta del
// propietario y la flota que esas pruebas crean). Cuentas ficticias @example.com.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";

const APP = process.env.APP_URL ?? "http://localhost:3000";
const SB = process.env.NEXT_PUBLIC_SUPABASE_URL;
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const PGPORT = process.env.E2E_PSQL_PORT ?? "54330";
const SECRETO = process.env.PROCESO_PLANIFICACION_SECRETO;
const CORREO_PROPIETARIO = "propietario.prueba@example.com";
const CLAVE_PROPIETARIO = "Prueba-Propietario-2026";

let fallas = 0;
let total = 0;
function esperar(cond, msg, extra) {
  total++;
  if (cond) console.log(`OK: ${msg}`);
  else {
    fallas++;
    console.log(`FALLÓ: ${msg}${extra !== undefined ? ` → ${typeof extra === "string" ? extra : JSON.stringify(extra).slice(0, 400)}` : ""}`);
  }
}
const sql = (q) => execFileSync("psql", ["-h", "127.0.0.1", "-p", PGPORT, "-U", "postgres", "-d", "rios", "-tAc", q], { encoding: "utf8" }).trim();

// Cada navegador simula una conexión distinta (los límites por IP de las pruebas anteriores no aplican).
let ipSiguiente = 10;
class Navegador {
  cookies = new Map();
  ip = `10.55.0.${ipSiguiente++}`;
  async pedir(ruta, { metodo = "GET", json, cabeceras = {} } = {}) {
    const h = { "x-forwarded-for": this.ip, ...cabeceras };
    if (this.cookies.size) h.cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ");
    if (json !== undefined) h["content-type"] = "application/json";
    const res = await fetch(APP + ruta, { method: metodo, headers: h, body: json === undefined ? undefined : JSON.stringify(json), redirect: "manual" });
    for (const c of res.headers.getSetCookie()) {
      const [par, ...attrs] = c.split(";");
      const i = par.indexOf("=");
      const nombre = par.slice(0, i).trim();
      const valor = par.slice(i + 1);
      if (attrs.some((a) => /max-age=0/i.test(a)) || valor === "") this.cookies.delete(nombre);
      else this.cookies.set(nombre, valor);
    }
    return res;
  }
  async json(ruta, opciones) {
    const r = await this.pedir(ruta, opciones);
    return { estado: r.status, ...(await r.json().catch(() => ({}))) };
  }
  async html(ruta) {
    const r = await this.pedir(ruta);
    return { estado: r.status, texto: await r.text() };
  }
}

async function token(correo, clave) {
  const r = await fetch(`${SB}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: ANON, "content-type": "application/json" }, body: JSON.stringify({ email: correo, password: clave }) });
  return (await r.json()).access_token;
}
const rest = async (jwt, ruta, { metodo = "GET", json, prefer } = {}) => {
  const h = { apikey: ANON, authorization: `Bearer ${jwt}`, "content-type": "application/json" };
  if (prefer) h.prefer = prefer;
  const r = await fetch(`${SB}/rest/v1${ruta}`, { method: metodo, headers: h, body: json ? JSON.stringify(json) : undefined });
  return { estado: r.status, datos: await r.json().catch(() => null) };
};

// ---------------------------------------------------------------------------
console.log("\n== Preparación: calendario real L-V 08:30-17:30 ==");
sql(`update configuracion set horario_reparto = '{"1":{"inicio":"08:30","fin":"17:30"},"2":{"inicio":"08:30","fin":"17:30"},"3":{"inicio":"08:30","fin":"17:30"},"4":{"inicio":"08:30","fin":"17:30"},"5":{"inicio":"08:30","fin":"17:30"}}'`);
// Los pedidos de las pruebas anteriores no deben contar para el límite global de 60 cada 10 minutos.
sql("update pedidos_domicilio set creado_en = creado_en - interval '20 minutes'");
const D = sql("select primera_fecha_entrega()");
// Un sábado a 3 días o más: si fuera mañana, la anticipación mínima lo rechazaría antes que el calendario.
const SABADO = sql("select d from generate_series(current_date + 3, current_date + 16, '1 day') d where extract(isodow from d) = 6 order by d limit 1").slice(0, 10);
esperar(sql("select array_to_string(dias_entrega, ',') from configuracion") === "1,2,3,4,5" && sql(`select extract(isodow from date '${D}')::int between 1 and 5`) === "t",
  `días de reparto lunes a viernes; primera fecha ${D}`);

const pedido = (telefono, extra = {}) => ({
  idempotencyKey: randomUUID(), solicitanteNombre: "Cliente de Vendedor", solicitanteTelefono: telefono, mismoReceptor: true,
  direccion: "Av. Pajaritos 1234", comuna: "Maipú", fechaEntrega: D, medioPago: "efectivo",
  lineas: [{ productoId: "bid-20", cantidad: 4 }], aceptaContacto: true, ...extra,
});

console.log("\n== 1. Calendario en el formulario público y en la planificación ==");
const vis = new Navegador();
let r = await vis.json("/api/domicilio/fechas");
const dows = (r.fechas ?? []).map((f) => new Date(`${f.fecha}T12:00:00Z`).getUTCDay());
esperar(r.ok && r.fechas.length > 0 && dows.every((d) => d >= 1 && d <= 5), "el selector de fechas solo ofrece lunes a viernes", r.fechas?.slice?.(0, 6));
esperar(!(r.fechas ?? []).some((f) => sql(`select count(*) from fechas_sin_entrega where fecha = '${f.fecha}'`) !== "0"), "el selector no ofrece feriados");
r = await vis.json("/api/domicilio/pedidos", { metodo: "POST", json: { ...pedido("+56 9 5100 0001", { fechaEntrega: SABADO }), abiertoMs: 20_000 } });
esperar(r.estado === 400 && /No hay reparto ese día/.test(r.error ?? ""), `el servidor rechaza un pedido para el sábado ${SABADO}`, r);
const pag = await vis.html("/domicilio");
esperar(pag.estado === 200 && pag.texto.includes("lunes a viernes de 08:30 a 17:30") && pag.texto.includes("Sin atención ni reparto sábados, domingos ni feriados") && !/sábados de 09:00/.test(pag.texto),
  "la landing muestra el horario L-V 08:30-17:30 sin sábado");
const faq = await vis.html("/preguntas-frecuentes");
esperar(faq.texto.includes("siguiente día hábil"), "preguntas frecuentes: fuera de horario se atiende el siguiente día hábil");
r = await vis.json("/api/procesos/planificar", { metodo: "POST", json: { fecha: SABADO }, cabeceras: { authorization: `Bearer ${SECRETO}` } });
esperar(r.ok && r.resultado?.estado === "omitida" && /sábados/.test(r.resultado?.motivo ?? "") && sql(`select count(*) from rutas where fecha = '${SABADO}'`) === "0",
  "el proceso de las 00:30 en un sábado registra el motivo y termina sin rutas", r);
esperar(sql(`select count(*) from ejecuciones_planificacion where fecha = '${SABADO}' and estado = 'omitida' and observaciones ->> 0 like 'Día no operativo%'`) === "1",
  "la ejecución omitida queda registrada con el motivo");

console.log("\n== 2. Habilitación de vendedores ==");
const v1 = new Navegador();
const v2 = new Navegador();
const intruso = new Navegador();
await v1.json("/api/auth/registro", { metodo: "POST", json: { nombre: "Vendedor Uno", correo: "vendedor1@example.com", clave: "Vendedor-Prueba-1" } });
await v2.json("/api/auth/registro", { metodo: "POST", json: { nombre: "Vendedora Dos", correo: "vendedor2@example.com", clave: "Vendedor-Prueba-2" } });
await intruso.json("/api/auth/registro", { metodo: "POST", json: { nombre: "Vendedor Falso", correo: "intruso.ventas@example.com", clave: "Intruso-Prueba-1" } });
esperar((await v1.pedir("/ventas")).status === 404, "registrarse no da acceso al portal de ventas");
r = await v1.json("/api/ventas/pedidos", { metodo: "POST", json: pedido("+56 9 5100 0002") });
esperar(r.estado === 403, "sin rol, la API de pedidos de vendedor responde 403", r);
r = await intruso.json("/api/portal/vendedores", { metodo: "POST", json: { nombre: "Yo", correo: "intruso.ventas@example.com" } });
esperar(r.estado === 403, "un usuario cualquiera no puede habilitarse como vendedor", r);
const sinSesion = new Navegador();
r = await sinSesion.json("/api/ventas/pedidos", { metodo: "POST", json: pedido("+56 9 5100 0003") });
esperar(r.estado === 401, "sin sesión, la API de vendedor responde 401", r);
const red = await sinSesion.pedir("/ventas");
esperar(red.status === 307 && red.headers.get("location")?.includes("/ingresar"), "sin sesión, /ventas redirige al ingreso");

const mau = new Navegador();
r = await mau.json("/api/auth/ingresar", { metodo: "POST", json: { correo: CORREO_PROPIETARIO, clave: CLAVE_PROPIETARIO } });
esperar(r.ok && r.destino === "/portal", "Mauricio ingresa", r);
r = await mau.json("/api/portal/vendedores", { metodo: "POST", json: { nombre: "Vendedor Uno", correo: "Vendedor1@Example.com" } });
esperar(r.ok && r.vinculado === true, "Mauricio habilita al vendedor 1 y su cuenta existente queda vinculada", r);
const V1 = r.id;
r = await mau.json("/api/portal/vendedores", { metodo: "POST", json: { nombre: "Vendedor Uno", correo: "vendedor1@example.com" } });
esperar(r.ok && r.id === V1 && sql("select count(*) from vendedores where correo = 'vendedor1@example.com'") === "1", "repetir la habilitación no duplica la cuenta", r);
r = await mau.json("/api/portal/vendedores", { metodo: "POST", json: { nombre: "Vendedora Dos", correo: "vendedor2@example.com" } });
const V2 = r.id;
r = await mau.json("/api/portal/vendedores", { metodo: "POST", json: { nombre: "Por Registrarse", correo: "pendiente.ventas@example.com" } });
esperar(r.ok && r.vinculado === false && /registre/.test(r.mensaje ?? ""), "un correo sin cuenta queda pendiente (no se crean cuentas ni claves)", r);
r = await mau.json("/api/portal/vendedores", { metodo: "POST", json: { nombre: "Mauricio", correo: CORREO_PROPIETARIO } });
esperar(r.estado === 400, "la cuenta del propietario no puede ser vendedor", r);
r = await mau.json(`/api/portal/vendedores/${V1}`, { metodo: "POST", json: { accion: "borrar" } });
esperar(r.estado === 400, "acciones no previstas se rechazan", r);

console.log("\n== 3. Pedidos de vendedores: atribución desde la sesión ==");
r = await v1.json("/api/auth/ingresar", { metodo: "POST", json: { correo: "vendedor1@example.com", clave: "Vendedor-Prueba-1", siguiente: "/portal/ventas" } });
esperar(r.ok && r.destino === "/ventas", "el vendedor ingresa a /ventas aunque pida el portal de Mauricio", r);
await v2.json("/api/auth/ingresar", { metodo: "POST", json: { correo: "vendedor2@example.com", clave: "Vendedor-Prueba-2" } });
let h = await v1.html("/ventas/nuevo");
esperar(h.estado === 200 && h.texto.includes("Datos del cliente") && h.texto.includes("Nuevo pedido"), "el vendedor abre el formulario de nuevo pedido (mismo formulario)");
r = await v1.json("/api/ventas/pedidos", { metodo: "POST", json: { ...pedido("+56 9 5100 0011"), vendedorId: V2, vendedor_id: V2, origen: "web" } });
esperar(r.estado === 201 && r.total === 10000 && /^[0-9a-f]{48}$/.test(r.token), "el vendedor 1 ingresa un pedido (mismas validaciones y total)", r);
const NV1 = r.numero;
esperar(sql(`select v.correo||'|'||p.origen||'|'||p.estado||'|'||p.confirmacion from pedidos_domicilio p join vendedores v on v.id = p.vendedor_id where p.numero = '${NV1}'`) === "vendedor1@example.com|vendedor|SOLICITADO|pendiente",
  "se atribuye al vendedor de la sesión aunque el cuerpo indique otro, y entra pendiente de confirmación");
esperar(sql(`select c.tasa||'|'||c.base_tipo||'|'||c.base_monto||'|'||c.monto||'|'||c.estado from comisiones c join pedidos_domicilio p on p.id = c.pedido_id where p.numero = '${NV1}'`) === "0.2000|neto_total|8403|1681|estimada",
  "comisión estimada calculada en la base: 20 % de $8.403 = $1.681");
const clave = randomUUID();
r = await v1.json("/api/ventas/pedidos", { metodo: "POST", json: pedido("+56 9 5100 0012", { idempotencyKey: clave, lineas: [{ productoId: "bid-20", cantidad: 6, envasesEntregados: 4 }], medioPago: "transferencia" }) });
const NV1b = r.numero;
r = await v1.json("/api/ventas/pedidos", { metodo: "POST", json: pedido("+56 9 5100 0012", { idempotencyKey: clave, lineas: [{ productoId: "bid-20", cantidad: 6, envasesEntregados: 4 }], medioPago: "transferencia" }) });
esperar(r.estado === 200 && r.repetido && r.numero === NV1b && sql(`select count(*) from comisiones c join pedidos_domicilio p on p.id = c.pedido_id where p.numero = '${NV1b}'`) === "1",
  "reenviar el mismo pedido no lo duplica ni duplica la comisión", r);
r = await v1.json("/api/ventas/pedidos", { metodo: "POST", json: pedido("+56 9 5100 0013", { fechaEntrega: SABADO }) });
esperar(r.estado === 400 && /No hay reparto ese día/.test(r.error ?? ""), "el vendedor tampoco puede agendar un sábado", r);
r = await v2.json("/api/ventas/pedidos", { metodo: "POST", json: pedido("+56 9 5100 0021") });
const NV2 = r.numero;
esperar(r.estado === 201, "la vendedora 2 ingresa su pedido", r);
r = await v2.json("/api/ventas/pedidos", { metodo: "POST", json: pedido("+56 9 5100 0011", { idempotencyKey: sql(`select idempotency_key from pedidos_domicilio where numero = '${NV1}'`) }) });
esperar(r.estado === 400 && !r.numero, "la vendedora 2 no puede reutilizar el envío del vendedor 1 para ver su pedido", r);
r = await vis.json("/api/domicilio/pedidos", { metodo: "POST", json: { ...pedido("+56 9 5100 0031"), abiertoMs: 20_000 } });
esperar(r.estado === 201 && sql(`select origen||'|'||coalesce(vendedor_id::text, '-') from pedidos_domicilio where numero = '${r.numero}'`) === "web|-"
  && sql(`select count(*) from comisiones c join pedidos_domicilio p on p.id = c.pedido_id where p.numero = '${r.numero}'`) === "0",
  "un pedido web no genera comisión");

console.log("\n== 4. Aislamiento por URL, API y consulta directa a Supabase ==");
const idNV1 = sql(`select id from pedidos_domicilio where numero = '${NV1}'`);
const idNV2 = sql(`select id from pedidos_domicilio where numero = '${NV2}'`);
h = await v1.html("/ventas");
esperar(h.estado === 200 && h.texto.includes(NV1) && h.texto.includes(NV1b) && !h.texto.includes(NV2), "el tablero del vendedor 1 muestra solo sus pedidos");
h = await v2.html(`/ventas?vendedor=${V1}`);
esperar(h.estado === 200 && h.texto.includes(NV2) && !h.texto.includes(NV1), "la vendedora 2 no ve los pedidos del vendedor 1 aunque lo pida en la URL");
for (const ruta of ["/portal", "/portal/ventas", `/portal/pedidos/${idNV2}`, "/reparto"]) {
  esperar((await v1.pedir(ruta)).status === 404, `el vendedor no entra a ${ruta}`);
}
r = await v1.json(`/api/portal/pedidos/${idNV2}`, { metodo: "POST", json: { accion: "anular", motivo: "x" } });
esperar(r.estado === 403, "el vendedor no puede usar las API del portal", r);
r = await v1.json(`/api/portal/vendedores/${V2}`, { metodo: "POST", json: { accion: "desactivar" } });
esperar(r.estado === 403, "el vendedor no puede desactivar a otro vendedor", r);
const jwt1 = await token("vendedor1@example.com", "Vendedor-Prueba-1");
let q = await rest(jwt1, "/pedidos_domicilio?select=numero,vendedor_id");
esperar(q.estado === 200 && q.datos.length === 2 && q.datos.every((x) => x.vendedor_id === V1), "consulta directa: el vendedor 1 solo recibe sus 2 pedidos", q.datos);
q = await rest(jwt1, `/pedidos_domicilio?id=eq.${idNV2}&select=*`);
esperar(q.estado === 200 && q.datos.length === 0, "consulta directa por id: el pedido del otro vendedor no existe para él");
q = await rest(jwt1, "/comisiones?select=monto,vendedor_id");
esperar(q.datos?.length === 2 && q.datos.every((x) => x.vendedor_id === V1), "consulta directa: solo sus comisiones");
q = await rest(jwt1, `/lineas_pedido_domicilio?pedido_id=eq.${idNV2}&select=*`);
esperar(q.datos?.length === 0, "consulta directa: no lee líneas de pedidos ajenos");
q = await rest(jwt1, "/vendedores?select=correo");
esperar(q.datos?.length === 1 && q.datos[0].correo === "vendedor1@example.com", "consulta directa: solo ve su propia ficha de vendedor");
q = await rest(jwt1, `/pedidos_domicilio?id=eq.${idNV1}`, { metodo: "PATCH", json: { vendedor_id: V2 }, prefer: "return=representation" });
esperar(sql(`select vendedor_id from pedidos_domicilio where id = '${idNV1}'`) === V1, "consulta directa: no puede cambiar la atribución", q);
q = await rest(jwt1, `/comisiones?pedido_id=eq.${idNV1}`, { metodo: "PATCH", json: { estado: "ganada", monto: 999999 }, prefer: "return=representation" });
esperar(sql(`select estado||'|'||monto from comisiones where pedido_id = '${idNV1}'`) === "estimada|1681", "consulta directa: no puede marcar su comisión como ganada ni cambiar el monto", q);
q = await rest(jwt1, "/comisiones", { metodo: "POST", json: { pedido_id: idNV2, vendedor_id: V1, tasa: 1, base_tipo: "total", base_monto: 10000, monto: 10000, pedido_creado_en: new Date().toISOString() } });
esperar(q.estado >= 400, "consulta directa: no puede crearse comisiones", q);
q = await rest(jwt1, "/rpc/habilitar_vendedor", { metodo: "POST", json: { p_correo: "intruso.ventas@example.com", p_nombre: "Amigo" } });
esperar(q.estado === 403 || q.estado === 401, "consulta directa: no puede habilitar a otro vendedor", q);

console.log("\n== 5. Vista de Mauricio ==");
h = await mau.html("/portal/ventas");
esperar(h.estado === 200 && h.texto.includes(NV1) && h.texto.includes(NV2) && h.texto.includes("Vendedor Uno") && h.texto.includes("Vendedora Dos") && h.texto.includes("Por vendedor"),
  "Mauricio ve los pedidos y comisiones de ambos vendedores");
h = await mau.html(`/portal/ventas?vendedor=${V2}&agrupar=semana`);
esperar(h.estado === 200 && h.texto.includes(NV2) && !h.texto.includes(NV1) && h.texto.includes("Resumen semanal"), "Mauricio filtra por vendedor y por semana");
for (const a of ["dia", "mes", "anio"]) {
  esperar((await mau.pedir(`/portal/ventas?agrupar=${a}`)).status === 200, `resumen ${a === "dia" ? "diario" : a === "mes" ? "mensual" : "anual"} disponible`);
}
h = await mau.html(`/portal/pedidos/${idNV1}`);
esperar(h.estado === 200 && h.texto.includes("Vendedor Uno") && h.texto.includes("Estimada"), "el detalle del pedido muestra el vendedor y su comisión");

console.log("\n== 6. Ciclo de la comisión: reprogramación, entrega, pago, reversa y anulación ==");
r = await mau.json(`/api/portal/pedidos/${idNV1}`, { metodo: "POST", json: { accion: "confirmar_telefono", nota: "Confirmado con el cliente" } });
const D2 = sql(`select siguiente_dia_operativo('${D}')`);
r = await mau.json(`/api/portal/pedidos/${idNV1}`, { metodo: "POST", json: { accion: "reprogramar", fecha: D2, motivo: "El cliente pidió otro día" } });
esperar(r.ok && sql(`select fecha_programada||'|'||vendedor_id from pedidos_domicilio where id = '${idNV1}'`) === `${D2}|${V1}`
  && sql(`select count(*) from movimientos_comision m join comisiones c on c.id = m.comision_id where c.pedido_id = '${idNV1}'`) === "1",
  "reprogramar conserva la atribución y no genera otra comisión", r);
r = await mau.json(`/api/portal/pedidos/${idNV1}`, { metodo: "POST", json: { accion: "reprogramar", fecha: SABADO, motivo: "Prueba sábado" } });
esperar(r.estado === 400, "tampoco se puede reprogramar a un sábado", r);
// Entrega y pago completos (la entrega se cierra en ruta; aquí se simula el cierre para aislar la regla).
sql(`update pedidos_domicilio set estado = 'ENTREGADO', entregado_en = now(), recibido_por = 'Cliente' where id = '${idNV1}'`);
esperar(sql(`select estado from comisiones where pedido_id = '${idNV1}'`) === "estimada", "entregado sin pagar: sigue estimada");
r = await mau.json(`/api/portal/pedidos/${idNV1}`, { metodo: "POST", json: { accion: "registrar_pago", monto: 10000, medio: "efectivo" } });
esperar(r.ok && sql(`select estado||'|'||(ganada_en is not null) from comisiones where pedido_id = '${idNV1}'`) === "ganada|true", "entregado y pagado: la comisión pasa a ganada con su fecha", r);
await mau.json(`/api/portal/pedidos/${idNV1}`, { metodo: "POST", json: { accion: "registrar_pago", monto: 100, medio: "efectivo" } });
esperar(sql(`select count(*) from movimientos_comision m join comisiones c on c.id = m.comision_id where c.pedido_id = '${idNV1}' and m.tipo = 'ganada'`) === "1", "un pago repetido no duplica la comisión ganada");
h = await v1.html("/ventas");
esperar(h.texto.includes("Ganada el") && h.texto.includes("Comisión ganada"), "el vendedor ve su comisión ganada con la fecha de reconocimiento");
const idNV2b = idNV2;
r = await mau.json(`/api/portal/pedidos/${idNV2b}`, { metodo: "POST", json: { accion: "anular", motivo: "El cliente desistió" } });
const r2 = await mau.json(`/api/portal/pedidos/${idNV2b}`, { metodo: "POST", json: { accion: "anular", motivo: "Otra vez" } });
esperar(r.ok && r2.estado === 400 && sql(`select estado from comisiones where pedido_id = '${idNV2b}'`) === "anulada"
  && sql(`select count(*) from movimientos_comision m join comisiones c on c.id = m.comision_id where c.pedido_id = '${idNV2b}' and m.tipo = 'anulada'`) === "1",
  "anular: la comisión queda anulada una sola vez y no suma ganada", [r, r2]);
// Corrección de la entrega: reversa registrada
sql(`update pedidos_domicilio set estado = 'SOLICITADO', entregado_en = null, recibido_por = null where id = '${idNV1}'`);
esperar(sql(`select string_agg(m.tipo||':'||m.efecto_ganada, ',' order by m.id) from movimientos_comision m join comisiones c on c.id = m.comision_id where c.pedido_id = '${idNV1}'`) === "estimada:0,ganada:1681,reversa:-1681",
  "si se corrige la entrega, la reversa queda registrada");
h = await mau.html("/portal/ventas");
esperar(h.texto.includes("Reversa") && /−\u2060?\$1\.681/.test(h.texto), "Mauricio ve la reversa en el detalle de comisiones ganadas");

console.log("\n== 7. Pedidos existentes con fecha no operativa: revisión sin cambios automáticos ==");
sql(`update pedidos_domicilio set fecha_programada = '${SABADO}' where numero = '${NV1b}'`);
h = await mau.html("/portal/pedidos");
esperar(h.texto.includes("en días sin atención ni reparto") && h.texto.includes(NV1b), "Mauricio ve el pedido agendado un sábado para revisarlo");
esperar(sql(`select fecha_programada from pedidos_domicilio where numero = '${NV1b}'`) === SABADO, "la fecha no se cambió automáticamente");
h = await mau.html(`/portal/reparto?fecha=${SABADO}`);
esperar(h.texto.includes("Día sin atención ni reparto"), "la vista de reparto avisa que el sábado no es operativo");
h = await mau.html("/portal");
esperar(h.texto.includes("Pedidos en días sin reparto"), "el inicio del portal muestra el indicador de revisión");

console.log("\n== 8. Desactivar un vendedor ==");
r = await mau.json(`/api/portal/vendedores/${V2}`, { metodo: "POST", json: { accion: "desactivar" } });
esperar(r.ok && (await v2.pedir("/ventas")).status === 404, "un vendedor desactivado pierde el acceso de inmediato", r);
esperar(sql(`select count(*) from comisiones where vendedor_id = '${V2}'`) === "1", "sus pedidos y comisiones se conservan");

console.log(`\n${total - fallas}/${total} verificaciones correctas (etapa 5: ventas y calendario)`);
process.exit(fallas ? 1 : 0);
