// Prueba de punta a punta de la Etapa 4: pedidos a domicilio, comprobantes, confirmación,
// planificación (manual, programada y concurrente), manifiesto y portal del repartidor.
// Se ejecuta después de permisos.mjs (usa la cuenta del propietario que esa prueba crea).
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";

const APP = process.env.APP_URL ?? "http://localhost:3000";
const SB = process.env.NEXT_PUBLIC_SUPABASE_URL;
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const PGPORT = process.env.E2E_PSQL_PORT ?? "54330";
const SECRETO = process.env.PROCESO_PLANIFICACION_SECRETO;
const DIR = mkdtempSync(join(tmpdir(), "e2e-ped-"));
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
const textoPdf = (bytes, nombre) => {
  const ruta = join(DIR, nombre);
  writeFileSync(ruta, bytes);
  return execFileSync("pdftotext", ["-layout", ruta, "-"], { encoding: "utf8" });
};

class Navegador {
  cookies = new Map();
  async pedir(ruta, { metodo = "GET", json, cuerpo, cabeceras = {} } = {}) {
    const h = { ...cabeceras };
    if (this.cookies.size) h.cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ");
    if (json !== undefined) h["content-type"] = "application/json";
    const res = await fetch(APP + ruta, { method: metodo, headers: h, body: json === undefined ? cuerpo : JSON.stringify(json), redirect: "manual" });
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
}
const rest = async (ruta, { metodo = "GET", json } = {}) => {
  const r = await fetch(`${SB}/rest/v1${ruta}`, { method: metodo, headers: { apikey: ANON, authorization: `Bearer ${ANON}`, "content-type": "application/json" }, body: json ? JSON.stringify(json) : undefined });
  return { estado: r.status, datos: await r.json().catch(() => null) };
};

// ---------------------------------------------------------------------------
console.log("\n== Preparación (configuración que haría Mauricio desde el portal) ==");
// Para que la prueba sirva cualquier día: reparto todos los días (los feriados reales se mantienen).
sql(`update configuracion set horario_reparto = '{"1":{"inicio":"08:30","fin":"17:30"},"2":{"inicio":"08:30","fin":"17:30"},"3":{"inicio":"08:30","fin":"17:30"},"4":{"inicio":"08:30","fin":"17:30"},"5":{"inicio":"08:30","fin":"17:30"},"6":{"inicio":"08:30","fin":"17:30"},"7":{"inicio":"08:30","fin":"17:30"}}'`);
sql("update configuracion_cotizacion set banco = 'Banco de Pruebas', tipo_cuenta = 'Cuenta corriente', numero_cuenta = '000-111-222', titular_cuenta = 'AGUA PURIFICADA RIOS DE MANANTIALES SPA'");
sql(`select configurar_secreto_proceso('${SECRETO}')`);
const D = sql("select primera_fecha_entrega()");
esperar(/^\d{4}-\d{2}-\d{2}$/.test(D), `primera fecha de entrega ${D}`);

const pedidoBase = (extra = {}) => ({
  idempotencyKey: randomUUID(),
  solicitanteNombre: "Ana Pérez",
  solicitanteTelefono: "+56 9 4000 0001",
  mismoReceptor: false,
  destinatarioNombre: "Luis Soto",
  destinatarioTelefono: "+56 9 4000 0002",
  direccion: "Manantiales 6083",
  comuna: "Quinta Normal",
  referencias: "Portón verde",
  fechaEntrega: D,
  medioPago: "transferencia",
  lineas: [{ productoId: "bid-20", cantidad: 4 }],
  aceptaContacto: true,
  abiertoMs: 20_000,
  ...extra,
});

// ---------------------------------------------------------------------------
console.log("\n== 1. Visitante: landing y pedido sin cuenta ==");
const vis = new Navegador();
const landing = await vis.pedir("/domicilio");
const html = await landing.text();
esperar(landing.status === 200 && html.includes("Agua purificada en tu puerta") && html.includes("Quien solicita también recibe"), "la landing de pedidos abre sin cuenta");
let r = await vis.json("/api/domicilio/cotizar", { metodo: "POST", json: { comuna: "Quinta Normal", lineas: [{ productoId: "bid-20", cantidad: 4 }] } });
esperar(r.ok && r.total === 10000 && r.preciosConIva === true && r.iva === 1597 && r.despacho === 0, "total calculado por la base: 4 recargas = $10.000 con IVA incluido", r);
r = await vis.json("/api/domicilio/cotizar", { metodo: "POST", json: { comuna: "Quinta Normal", lineas: [{ productoId: "bid-20", cantidad: 4, envasesEntregados: 3 }] } });
esperar(r.ok && r.total === 12600 && r.envases === 2600, "sin envase para cambiar se suma el envase nuevo ($2.500 + $2.600 = $5.100)", r);
r = await vis.json("/api/domicilio/cotizar", { metodo: "POST", json: { comuna: "Quinta Normal", lineas: [{ productoId: "bid-20", cantidad: 3 }] } });
esperar(r.estado === 422 && /mínimo a domicilio es de 4 bidones/.test(r.errores?.[0] ?? ""), "pedido mínimo a domicilio de 4 bidones", r);
r = await vis.json("/api/domicilio/cotizar", { metodo: "POST", json: { comuna: "Talagante", lineas: [{ productoId: "bid-20", cantidad: 4 }] } });
esperar(r.estado === 422 && /Talagante/.test(r.errores?.[0] ?? ""), "una comuna sin reparto (Talagante) es rechazada", r);
r = await vis.json("/api/domicilio/cotizar", { metodo: "POST", json: { comuna: "Buin", lineas: [{ productoId: "bid-20", cantidad: 4 }] } });
esperar(r.ok && r.total === 10000, "Buin tiene reparto y despacho sin costo", r);
esperar(/36(<!-- -->)? comunas/.test(html) && !/Talagante/.test(html), "la landing informa 36 comunas y no ofrece las comunas sin reparto");
r = await vis.json("/api/domicilio/cotizar", { metodo: "POST", json: { comuna: "Quinta Normal", lineas: [{ productoId: "dis-sob", cantidad: 1 }] } });
esperar(r.estado === 422 && r.errores?.[0]?.includes("precio a domicilio"), "un producto sin precio a domicilio no se puede pedir", r);
r = await vis.json("/api/domicilio/fechas");
esperar(r.ok && r.fechas?.[0]?.fecha === D, "las fechas ofrecidas salen del calendario configurado", r.fechas?.slice?.(0, 2));

const p1 = pedidoBase({ lineas: [{ productoId: "bid-20", cantidad: 4, precioNeto: 1 }], total: 1 });
r = await vis.json("/api/domicilio/pedidos", { metodo: "POST", json: p1 });
esperar(r.estado === 201 && /^PD-\d{4}-\d{6}$/.test(r.numero) && /^[0-9a-f]{48}$/.test(r.token) && r.total === 10000, "pedido con solicitante y destinatario distintos (precio enviado por el navegador ignorado)", r);
const N1 = r.numero;
const T1 = r.token;
const fila1 = sql(`select solicitante_nombre||'|'||destinatario_nombre||'|'||destinatario_telefono||'|'||estado||'|'||confirmacion||'|'||pago_estado from pedidos_domicilio where numero = '${N1}'`);
esperar(fila1 === "Ana Pérez|Luis Soto|+56940000002|SOLICITADO|pendiente|pendiente", "queda SOLICITADO, pendiente de confirmación y con ambos contactos", fila1);
r = await vis.json("/api/domicilio/pedidos", { metodo: "POST", json: p1 });
esperar(r.estado === 200 && r.repetido === true && r.numero === N1 && !r.token, "reenviar el mismo formulario no duplica el pedido", r);
esperar(sql(`select count(*) from pedidos_domicilio where solicitante_telefono = '+56940000001'`) === "1", "solo existe un pedido");
r = await vis.json("/api/domicilio/pedidos", { metodo: "POST", json: pedidoBase({ sitioWeb: "http://spam" }) });
esperar(r.estado === 400, "campo trampa completado: rechazado sin guardar", r);
r = await vis.json("/api/domicilio/pedidos", { metodo: "POST", json: pedidoBase({ abiertoMs: 300 }) });
esperar(r.estado === 400, "envío automático instantáneo: rechazado", r);
r = await vis.json("/api/domicilio/pedidos", { metodo: "POST", json: pedidoBase({ fechaEntrega: "2020-01-01" }) });
esperar(r.estado === 400 && /anticipaci/.test(r.error), "fecha fuera del calendario rechazada por la base", r);
r = await vis.json("/api/domicilio/pedidos", { metodo: "POST", json: pedidoBase({ mismoReceptor: true, destinatarioNombre: undefined, destinatarioTelefono: undefined, solicitanteTelefono: "+56 9 4000 0003", medioPago: "efectivo" }) });
esperar(r.estado === 201, "“quien solicita también recibe”", r);
const N2 = r.numero;
esperar(sql(`select destinatario_nombre||'|'||destinatario_telefono from pedidos_domicilio where numero = '${N2}'`) === "Ana Pérez|+56940000003", "el destinatario se completa con los datos del solicitante");

console.log("\n== 2. Seguimiento y comprobante ==");
r = await vis.json("/api/domicilio/seguimiento", { metodo: "POST", json: { numero: N1, token: T1 } });
esperar(r.ok && r.pedido?.confirmacion === "pendiente" && r.pedido?.transferencia?.banco === "Banco de Pruebas", "el cliente ve su pedido y los datos para transferir con su enlace", r);
r = await vis.json("/api/domicilio/seguimiento", { metodo: "POST", json: { numero: N1, token: "0".repeat(48) } });
esperar(r.estado === 404, "con otro token no se ve el pedido", r);
const png = Buffer.from("89504e470d0a1a0a0000000d4948445200000001000000010806000000", "hex");
const subir = async (bytes, nombre, token = T1) => {
  const f = new FormData();
  f.set("numero", N1);
  f.set("token", token);
  f.set("monto", "10000");
  f.set("archivo", new Blob([bytes]), nombre);
  return vis.json("/api/domicilio/comprobante", { metodo: "POST", cuerpo: f });
};
r = await subir(Buffer.from("<html><script>alert(1)</script>"), "comprobante.png");
esperar(r.estado === 415, "un HTML disfrazado de imagen es rechazado", r);
r = await subir(png, "comprobante.png", "1".repeat(48));
esperar(r.estado === 404, "subir con un token ajeno es rechazado", r);
r = await subir(png, "comprobante.png");
esperar(r.estado === 201, "comprobante subido", r);
esperar(sql(`select pago_estado||'|'||confirmacion from pedidos_domicilio where numero = '${N1}'`) === "en_revision|pendiente", "el comprobante queda en revisión y NO confirma el pedido");
const idComp = sql(`select c.id from comprobantes_pago c join pedidos_domicilio p on p.id = c.pedido_id where p.numero = '${N1}'`);

console.log("\n== 3. Un visitante no accede a pedidos, comprobantes ni manifiestos ==");
for (const t of ["pedidos_domicilio", "lineas_pedido_domicilio", "comprobantes_pago", "eventos_pedido", "pedidos_tokens", "rutas", "paradas", "intentos_entrega", "procesos_secretos"]) {
  const x = await rest(`/${t}?select=*`);
  esperar(x.estado >= 400 || (Array.isArray(x.datos) && x.datos.length === 0), `PostgREST anónimo: ${t} sin acceso`, x.datos);
}
esperar((await rest("/rpc/pedido_por_token", { metodo: "POST", json: { p_numero: N1, p_token: T1 } })).estado >= 400, "PostgREST anónimo: no puede llamar funciones internas");
esperar((await rest("/rpc/confirmar_pedido_telefono", { metodo: "POST", json: { p_id: randomUUID(), p_nota: "hack" } })).estado >= 400, "PostgREST anónimo: no puede confirmar pedidos");
esperar((await rest("/rpc/planificar_reparto", { metodo: "POST", json: { p_fecha: D } })).estado >= 400, "PostgREST anónimo: no puede planificar");
for (const [m, u] of [["GET", `/api/portal/comprobantes/${idComp}/archivo`], ["POST", `/api/portal/reparto/planificar`], ["GET", "/portal/pedidos"], ["GET", "/reparto"]]) {
  const x = await vis.pedir(u, { metodo: m, json: m === "POST" ? { fecha: D } : undefined });
  esperar([401, 307, 308].includes(x.status), `visitante: ${m} ${u.replace(/[0-9a-f-]{36}/, ":id")} → ${x.status}`);
}

console.log("\n== 4. Proceso programado protegido ==");
r = await vis.json("/api/procesos/planificar", { metodo: "POST", json: {} });
esperar(r.estado === 401, "sin secreto: 401", r);
r = await vis.json("/api/procesos/planificar", { metodo: "POST", json: {}, cabeceras: { authorization: `Bearer ${"x".repeat(40)}` } });
esperar(r.estado === 401, "secreto incorrecto: 401", r);
esperar((await rest("/rpc/ejecutar_planificacion_programada", { metodo: "POST", json: { p_secreto: "x".repeat(40) } })).estado >= 400, "llamada directa a la base con secreto incorrecto: rechazada");

console.log("\n== 5. Mauricio: revisión de comprobante, confirmación telefónica, flota ==");
const mau = new Navegador();
r = await mau.json("/api/auth/ingresar", { metodo: "POST", json: { correo: CORREO_PROPIETARIO, clave: CLAVE_PROPIETARIO } });
esperar(r.ok && r.destino === "/portal", "Mauricio ingresa", r);
let pag = await mau.pedir("/portal/pedidos?confirmacion=pendiente");
esperar(pag.status === 200 && (await pag.text()).includes(N1), "el listado filtra los pedidos por confirmar");
const arch = await mau.pedir(`/api/portal/comprobantes/${idComp}/archivo`);
esperar(arch.status === 200 && arch.headers.get("content-type") === "image/png" && arch.headers.get("x-content-type-options") === "nosniff" && arch.headers.get("cache-control")?.includes("no-store"), "Mauricio ve el comprobante (privado, sin caché)");
r = await mau.json(`/api/portal/comprobantes/${idComp}`, { metodo: "POST", json: { aprobar: true } });
esperar(r.estado === 400, "aprobar exige el monto verificado", r);
r = await mau.json(`/api/portal/comprobantes/${idComp}`, { metodo: "POST", json: { aprobar: true, monto: 10000 } });
esperar(r.ok && sql(`select pago_estado||'|'||confirmacion||'|'||metodo_confirmacion from pedidos_domicilio where numero = '${N1}'`) === "pagado|confirmado|comprobante", "aprobar el comprobante confirma el pedido y lo marca pagado", r);
const id2 = sql(`select id from pedidos_domicilio where numero = '${N2}'`);
r = await mau.json(`/api/portal/pedidos/${id2}`, { metodo: "POST", json: { accion: "confirmar_telefono", nota: "" } });
esperar(r.estado === 400, "la confirmación telefónica exige anotar la llamada", r);
r = await mau.json(`/api/portal/pedidos/${id2}`, { metodo: "POST", json: { accion: "confirmar_telefono", nota: "Hablé con Ana, paga en efectivo" } });
esperar(r.ok && sql(`select confirmacion||'|'||metodo_confirmacion||'|'||pago_estado from pedidos_domicilio where id = '${id2}'`) === "confirmado|telefono|pendiente", "confirmado por teléfono con pago pendiente (estados separados)", r);
r = await vis.json("/api/domicilio/pedidos", { metodo: "POST", json: pedidoBase({ solicitanteTelefono: "+56 9 4000 0004", medioPago: "efectivo", direccion: "Sin confirmar 1" }) });
const N3 = r.numero;
esperar(r.estado === 201, "un tercer pedido queda sin confirmar");

// Flota: repartidores con cuenta vinculada por Mauricio
const rep1 = new Navegador();
await rep1.json("/api/auth/registro", { metodo: "POST", json: { nombre: "Pedro Repartidor", correo: "repartidor1@example.com", clave: "Repartidor-Prueba-1" } });
const rep2 = new Navegador();
await rep2.json("/api/auth/registro", { metodo: "POST", json: { nombre: "Otro Repartidor", correo: "repartidor2@example.com", clave: "Repartidor-Prueba-2" } });
esperar((await rep1.pedir("/reparto")).status === 404, "registrarse no da acceso al portal del repartidor");
r = await mau.json("/api/portal/flota/repartidores", { metodo: "POST", json: { nombre: "Pedro", telefono: "+56 9 4000 0009", activo: true } });
const idRep1 = r.id;
r = await mau.json("/api/portal/flota/repartidores", { metodo: "POST", json: { nombre: "Otro", telefono: null, activo: true } });
const idRep2 = r.id;
esperar(!!idRep1 && !!idRep2, "Mauricio crea las fichas de repartidores");
r = await mau.json(`/api/portal/flota/repartidores/${idRep1}/vincular`, { metodo: "POST", json: { correo: CORREO_PROPIETARIO } });
esperar(r.estado >= 400, "no se puede vincular la cuenta del propietario como repartidor", r);
r = await mau.json(`/api/portal/flota/repartidores/${idRep1}/vincular`, { metodo: "POST", json: { correo: "repartidor1@example.com" } });
esperar(r.ok, "Mauricio vincula la cuenta del repartidor", r);
await mau.json(`/api/portal/flota/repartidores/${idRep2}/vincular`, { metodo: "POST", json: { correo: "repartidor2@example.com" } });
r = await mau.json("/api/portal/flota/vehiculos", { metodo: "POST", json: { nombre: "Camioneta 1", patente: "AB1234", capacidadUnidades: 30, repartidorId: idRep1, activo: true } });
esperar(r.estado === 201, "vehículo con capacidad y repartidor", r);
await mau.json("/api/portal/flota/vehiculos", { metodo: "POST", json: { nombre: "Camioneta 2", patente: null, capacidadUnidades: 10, repartidorId: idRep2, activo: true } });

console.log("\n== 6. Planificación: manual, repetida, simultánea y programada ==");
r = await mau.json("/api/portal/reparto/planificar", { metodo: "POST", json: { fecha: D } });
esperar(r.ok && r.resultado?.asignados === 2 && r.resultado?.sinConfirmar === 1, "planificar incluye los 2 confirmados y excluye el no confirmado", r.resultado ?? r);
const rutas1 = sql(`select count(*) from rutas where fecha = '${D}'`);
const paradas1 = Number(sql(`select count(*) from paradas where fecha = '${D}' and estado = 'pendiente'`));
// Un pedido nuevo confirmado antes de que se disparen 4 ejecuciones programadas a la vez.
r = await vis.json("/api/domicilio/pedidos", { metodo: "POST", json: pedidoBase({ solicitanteTelefono: "+56 9 4000 0005", medioPago: "efectivo", direccion: "Concurrente 5" }) });
const id5 = sql(`select id from pedidos_domicilio where numero = '${r.numero}'`);
await mau.json(`/api/portal/pedidos/${id5}`, { metodo: "POST", json: { accion: "confirmar_telefono", nota: "Confirmado antes del proceso" } });
const simultaneas = await Promise.all([1, 2, 3, 4].map(() => vis.json("/api/procesos/planificar", { metodo: "POST", json: { fecha: D }, cabeceras: { authorization: `Bearer ${SECRETO}` } })));
esperar(simultaneas.every((x) => x.ok), "4 ejecuciones programadas simultáneas responden", simultaneas.map((x) => x.estado));
const asignadas = simultaneas.reduce((a, x) => a + (x.resultado?.asignados ?? 0), 0);
esperar(asignadas === 1, "entre las 4 ejecuciones simultáneas el pedido nuevo se asigna una sola vez", simultaneas.map((x) => x.resultado));
esperar(sql(`select count(*) from rutas where fecha = '${D}'`) === rutas1 && Number(sql(`select count(*) from paradas where fecha = '${D}' and estado = 'pendiente'`)) === paradas1 + 1 && sql(`select count(*) from paradas where pedido_id = '${id5}'`) === "1", `sin manifiestos ni paradas duplicados (${rutas1} ruta/s)`);
r = await vis.json("/api/procesos/planificar", { metodo: "POST", json: { fecha: D }, cabeceras: { authorization: `Bearer ${SECRETO}` } });
esperar(r.ok && r.resultado?.asignados === 0, "repetir el proceso después no asigna nada nuevo", r.resultado);
esperar(sql(`select count(*) from ejecuciones_planificacion where fecha = '${D}' and origen = 'automatico'`) === "5", "cada ejecución queda registrada (ok u omitida por concurrencia)");
const idRuta = sql(`select id from rutas where fecha = '${D}' order by numero limit 1`);

// Confirmado después de las 00:30
const id3 = sql(`select id from pedidos_domicilio where numero = '${N3}'`);
await mau.json(`/api/portal/pedidos/${id3}`, { metodo: "POST", json: { accion: "confirmar_telefono", nota: "Confirmado tarde" } });
pag = await mau.pedir(`/portal/reparto?fecha=${D}`);
const txtRep = await pag.text();
esperar(pag.status === 200 && txtRep.includes("pendientes de asignación") && txtRep.includes(N3), "un pedido confirmado después de planificar queda visible como pendiente de asignación");
r = await mau.json(`/api/portal/pedidos/${id3}`, { metodo: "POST", json: { accion: "agregar_a_ruta", rutaId: idRuta } });
esperar(r.ok, "Mauricio lo incorpora manualmente a la ruta", r);
r = await mau.json(`/api/portal/pedidos/${id3}`, { metodo: "POST", json: { accion: "agregar_a_ruta", rutaId: idRuta } });
esperar(r.estado === 409, "no se puede agregar dos veces", r);

console.log("\n== 7. Repartidor ==");
r = await rep1.json("/api/auth/ingresar", { metodo: "POST", json: { correo: "repartidor1@example.com", clave: "Repartidor-Prueba-1", siguiente: "/portal" } });
esperar(r.ok && r.destino === "/reparto", "el repartidor ingresa y es enviado a /reparto (no al portal)", r);
esperar((await rep1.pedir("/portal")).status === 404 && (await rep1.json("/api/portal/pedidos/" + id2, { metodo: "POST", json: { accion: "anular", motivo: "x" } })).estado === 403, "el repartidor no accede al portal de Mauricio");
pag = await rep1.pedir("/reparto");
esperar(pag.status === 200 && (await pag.text()).includes("R-"), "ve su ruta asignada");
r = await rep1.json(`/api/reparto/rutas/${idRuta}`);
const paradas = r.manifiesto?.paradas ?? [];
esperar(r.ok && paradas.length === 4, "ve el manifiesto de su ruta (4 paradas)", r);
esperar(paradas.some((p) => p.pedido.solicitante.nombre === "Ana Pérez" && p.pedido.destinatario.nombre === "Luis Soto"), "el manifiesto distingue solicitante y destinatario");
r = await rep2.json(`/api/reparto/rutas/${idRuta}`);
esperar(r.estado === 404, "otro repartidor no ve esta ruta", r);
const pEnt = paradas.find((p) => p.pedido.numero === N1);
const pNo = paradas.find((p) => p.pedido.numero === N2);
const k1 = randomUUID();
r = await rep1.json(`/api/reparto/paradas/${pEnt.id}`, { metodo: "POST", json: { resultado: "ENTREGADO", receptor: "Luis", idempotencyKey: k1 } });
esperar(r.estado === 403, "no puede cerrar paradas antes de que se inicie el reparto", r);
r = await mau.json(`/api/portal/reparto/rutas/${idRuta}`, { metodo: "POST", json: { accion: "iniciar" } });
esperar(r.ok, "Mauricio inicia el reparto", r);
r = await rep1.json(`/api/reparto/paradas/${pEnt.id}`, { metodo: "POST", json: { resultado: "ENTREGADO", idempotencyKey: k1 } });
esperar(r.estado === 400, "ENTREGADO exige quién recibió", r);
r = await rep1.json(`/api/reparto/paradas/${pEnt.id}`, { metodo: "POST", json: { resultado: "ENTREGADO", receptor: "Luis Soto", idempotencyKey: k1 } });
esperar(r.ok && r.cierre?.resultado === "ENTREGADO" && r.cierre?.repetido === false, "cierre ENTREGADO guardado", r);
r = await rep1.json(`/api/reparto/paradas/${pEnt.id}`, { metodo: "POST", json: { resultado: "ENTREGADO", receptor: "Luis Soto", idempotencyKey: k1 } });
esperar(r.ok && r.cierre?.repetido === true, "reintento tras perder la conexión: devuelve el cierre guardado sin duplicar", r);
r = await rep1.json(`/api/reparto/paradas/${pEnt.id}`, { metodo: "POST", json: { resultado: "ENTREGADO", receptor: "Otra", idempotencyKey: randomUUID() } });
esperar(r.estado === 400 && /ya fue cerrada/.test(r.error), "no se puede marcar ENTREGADO dos veces", r);
esperar(sql(`select estado||'|'||recibido_por||'|'||(entregado_en is not null)||'|'||(entregado_por = '${idRep1}') from pedidos_domicilio where numero = '${N1}'`) === "ENTREGADO|Luis Soto|true|true", "registra fecha y hora real, repartidor y quién recibió");
const esperada = sql(`select siguiente_dia_operativo(greatest('${D}'::date, hoy_negocio()))`);
r = await rep1.json(`/api/reparto/paradas/${pNo.id}`, { metodo: "POST", json: { resultado: "NO_ENTREGADO", motivo: "Nadie en el domicilio", idempotencyKey: randomUUID() } });
esperar(r.ok && r.cierre?.nuevaFecha === esperada, `NO_ENTREGADO reprograma para el siguiente día operativo (${esperada})`, r);
esperar(sql(`select estado||'|'||confirmacion||'|'||fecha_programada from pedidos_domicilio where numero = '${N2}'`) === `SOLICITADO|confirmado|${esperada}`, "el pedido vuelve a SOLICITADO conservando la confirmación");
const idIntento = sql(`select id from intentos_entrega where parada_id = '${pEnt.id}'`);
r = await rep1.json(`/api/portal/reparto/intentos/${idIntento}`, { metodo: "POST", json: { motivo: "Me equivoqué" } });
esperar(r.estado === 403, "el repartidor no puede corregir cierres", r);
const pdf = await rep1.pedir(`/api/reparto/rutas/${idRuta}/pdf`);
const txt = textoPdf(Buffer.from(await pdf.arrayBuffer()), "manifiesto.pdf");
esperar(pdf.status === 200 && txt.includes("MANIFIESTO DE REPARTO") && txt.includes("NO ES FACTURA") && txt.includes(N1) && txt.includes("Luis Soto"), "el repartidor descarga el manifiesto en PDF (documento operativo interno)");
esperar((await rep2.pedir(`/api/reparto/rutas/${idRuta}/pdf`)).status === 404, "otro repartidor no puede descargar ese manifiesto");

console.log("\n== 8. Correcciones solo por Mauricio, con auditoría ==");
r = await mau.json(`/api/portal/reparto/intentos/${idIntento}`, { metodo: "POST", json: { motivo: "Entregado al vecino, se corrige" } });
esperar(r.ok && sql(`select estado from pedidos_domicilio where numero = '${N1}'`) === "SOLICITADO", "Mauricio revierte el cierre", r);
esperar(sql(`select count(*) from eventos_pedido e join pedidos_domicilio p on p.id = e.pedido_id where p.numero = '${N1}' and e.tipo = 'cierre_revertido' and e.actor_tipo = 'propietario'`) === "1", "la corrección queda auditada con su autor");
esperar(sql(`select count(*) from intentos_entrega i join pedidos_domicilio p on p.id = i.pedido_id where p.numero = '${N1}'`) === "1", "el intento corregido se conserva");
r = await mau.json(`/api/portal/pedidos/${id3}`, { metodo: "POST", json: { accion: "anular", motivo: "Cliente desistió" } });
esperar(r.ok && sql(`select count(*) from paradas where pedido_id = '${id3}' and estado = 'pendiente'`) === "0", "anular retira el pedido de la ruta pendiente", r);
pag = await mau.pedir(`/portal/pedidos/${id2}`);
const det = await pag.text();
esperar(pag.status === 200 && det.includes("No entregado") && det.includes("Nadie en el domicilio"), "el detalle muestra el historial de intentos y reprogramaciones");
esperar((await mau.pedir(`/api/portal/reparto/rutas/${idRuta}/pdf?descargar=1`)).headers.get("content-disposition")?.startsWith("attachment"), "Mauricio descarga el manifiesto");

console.log(`\n${total - fallas}/${total} verificaciones correctas (etapa 4)`);
process.exit(fallas ? 1 : 0);
