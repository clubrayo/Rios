// Prueba de punta a punta de la Etapa 5.4: administración de productos.
// Se ejecuta después de permisos.mjs, pedidos.mjs y ventas.mjs (usa la cuenta del propietario,
// el cliente "Ñuñoa Agua Limitada" y el vendedor 1 que esas pruebas crean). Cuentas ficticias @example.com.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";

const APP = process.env.APP_URL ?? "http://localhost:3000";
const SB = process.env.NEXT_PUBLIC_SUPABASE_URL;
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const PGPORT = process.env.E2E_PSQL_PORT ?? "54330";
const CAPTURAS = process.env.E2E_CAPTURAS; // carpeta opcional para capturas de pantalla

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

let ipSiguiente = 10;
class Navegador {
  cookies = new Map();
  ip = `10.54.0.${ipSiguiente++}`;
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
const rest = async (jwt, ruta, { metodo = "GET", json } = {}) => {
  const r = await fetch(`${SB}/rest/v1${ruta}`, { method: metodo, headers: { apikey: ANON, authorization: `Bearer ${jwt ?? ANON}`, "content-type": "application/json", prefer: "return=representation" }, body: json ? JSON.stringify(json) : undefined });
  return { estado: r.status, datos: await r.json().catch(() => null) };
};

const D = sql("select primera_fecha_entrega()");
sql("update pedidos_domicilio set creado_en = creado_en - interval '20 minutes'");
const pedido = (telefono, lineas, extra = {}) => ({
  idempotencyKey: randomUUID(), solicitanteNombre: "Cliente Catálogo", solicitanteTelefono: telefono, mismoReceptor: true,
  direccion: "Av. Pajaritos 1234", comuna: "Maipú", fechaEntrega: D, medioPago: "efectivo", lineas, aceptaContacto: true, ...extra,
});
const PRODUCTO = {
  sku: "BOT-500", nombre: "Botella 500 ml", descripcion: "Agua purificada en botella.", presentacion: "500 ml", categoria: "accesorio",
  ventaEmpresas: false, ventaDomicilio: false, precioNeto: 700, esPrecioDemo: false, precioDomicilio: 900,
  retornable: false, precioEnvaseNeto: null, precioEnvaseDomicilio: null, unidadesCarga: 0.05, controlaStock: false, stockDisponible: 0,
};

const mau = new Navegador();
const v1 = new Navegador();
const vis = new Navegador();
let r = await mau.json("/api/auth/ingresar", { metodo: "POST", json: { correo: "propietario.prueba@example.com", clave: "Prueba-Propietario-2026" } });
await v1.json("/api/auth/ingresar", { metodo: "POST", json: { correo: "vendedor1@example.com", clave: "Vendedor-Prueba-1" } });
const jwtV1 = await token("vendedor1@example.com", "Vendedor-Prueba-1");
const jwtMau = await token("propietario.prueba@example.com", "Prueba-Propietario-2026");

console.log("\n== 1. Acceso a Portal › Productos ==");
let h = await mau.html("/portal/productos");
esperar(h.estado === 200 && h.texto.includes("Bidón 20 litros") && h.texto.includes("Categorías"), "el propietario abre Portal › Productos");
esperar((await v1.pedir("/portal/productos")).status !== 200, "un vendedor no abre Portal › Productos");
const red = await vis.pedir("/portal/productos");
esperar(red.status === 307 && red.headers.get("location")?.includes("/ingresar"), "sin sesión, Portal › Productos redirige al ingreso");
h = await mau.html("/portal/operacion");
esperar(h.texto.includes("Portal › Productos") && !h.texto.includes("Empresas: precio neto (+ IVA)"), "Operación ya no edita productos: enlaza a Portal › Productos");

console.log("\n== 2. Permisos: solo el propietario cambia el catálogo ==");
r = await v1.json("/api/portal/productos", { metodo: "POST", json: { producto: PRODUCTO, clave: randomUUID() } });
esperar(r.estado === 403, "API: un vendedor no crea productos", r);
r = await vis.json("/api/portal/productos", { metodo: "POST", json: { producto: PRODUCTO, clave: randomUUID() } });
esperar(r.estado === 401, "API: un visitante no crea productos", r);
let p = await rest(jwtV1, "/rpc/crear_producto", { metodo: "POST", json: { p: PRODUCTO, p_clave: randomUUID() } });
esperar(p.estado >= 400 && /No autorizado/.test(JSON.stringify(p.datos)), "PostgREST: un vendedor no llama a crear_producto", p);
p = await rest(null, "/rpc/crear_producto", { metodo: "POST", json: { p: PRODUCTO, p_clave: randomUUID() } });
esperar(p.estado >= 400, "PostgREST: un visitante no llama a crear_producto", p);
p = await rest(jwtMau, "/productos?sku=eq.BID-20", { metodo: "PATCH", json: { precio_neto: 1 } });
esperar(p.estado >= 400 && sql("select precio_neto from productos where sku = 'BID-20'") === "2500", "PostgREST: ni el propietario cambia precios sin pasar por las funciones (auditadas)", p);
p = await rest(jwtV1, "/productos?sku=eq.DIS-USB", { metodo: "DELETE" });
esperar(p.estado >= 400 && sql("select count(*) from productos where sku = 'DIS-USB'") === "1", "PostgREST: nadie borra productos", p);
p = await rest(jwtV1, "/cambios_precio_producto?select=id");
esperar(p.estado === 200 && Array.isArray(p.datos) && p.datos.length === 0, "un vendedor no ve el historial de precios", p);

console.log("\n== 3. Crear (idempotente) y validar ==");
const clave = randomUUID();
r = await mau.json("/api/portal/productos", { metodo: "POST", json: { producto: PRODUCTO, clave } });
esperar(r.ok && r.sku === "BOT-500" && !r.repetido, "el propietario crea el producto", r);
const ID = r.id;
r = await mau.json("/api/portal/productos", { metodo: "POST", json: { producto: PRODUCTO, clave } });
esperar(r.ok && r.repetido && r.id === ID && sql("select count(*) from productos where sku = 'BOT-500'") === "1", "reenviar el mismo formulario no duplica", r);
r = await mau.json("/api/portal/productos", { metodo: "POST", json: { producto: { ...PRODUCTO, nombre: "Otra" }, clave: randomUUID() } });
esperar(r.estado === 409 && /Ya existe un producto con el código BOT-500/.test(r.error ?? ""), "un código repetido se rechaza con un mensaje claro", r);
r = await mau.json("/api/portal/productos", { metodo: "POST", json: { producto: { ...PRODUCTO, sku: "NEG-1", precioNeto: -1 }, clave: randomUUID() } });
esperar(r.estado === 400, "un precio negativo se rechaza", r);
r = await mau.json("/api/portal/productos", { metodo: "POST", json: { producto: { ...PRODUCTO, sku: "TOT-1", total: 1 }, clave: randomUUID() } });
esperar(r.estado === 400, "no se aceptan campos que no son del producto", r);
esperar(sql(`select count(*) from auditoria where accion = 'crear_producto' and entidad_id = '${ID}'`) === "1", "la creación queda en la auditoría");

console.log("\n== 4. Sin canal no se ofrece ==");
h = await vis.html("/catalogo");
esperar(h.estado === 200 && !h.texto.includes("Botella 500 ml"), "sin canal, no aparece en el catálogo de empresas");
h = await vis.html("/domicilio");
esperar(!h.texto.includes("Botella 500 ml"), "sin canal, no aparece en el formulario a domicilio");
r = await vis.json("/api/cotizar", { metodo: "POST", json: { comuna: "Maipú", lineas: [{ productoId: "bot-500", cantidad: 12 }, { productoId: "bid-20", cantidad: 10 }], frecuencia: "puntual" } });
esperar(!r.ok, "sin canal, el cotizador de empresas lo rechaza", r);
p = await rest(null, "/productos?sku=eq.BOT-500&select=sku");
esperar(p.estado === 200 && p.datos.length === 0, "sin canal, ni siquiera se lee por PostgREST", p);

console.log("\n== 5. Publicar en ambos canales, con precios y versión ==");
let version = sql(`select to_json(actualizado_en)#>>'{}' from productos where id = '${ID}'`);
r = await mau.json(`/api/portal/productos/${ID}`, { metodo: "PUT", json: { producto: { ...PRODUCTO, ventaEmpresas: true, ventaDomicilio: true, precioNeto: 800, precioDomicilio: 1000 }, version } });
esperar(r.ok && !r.sinCambios, "el propietario lo publica en empresas y domicilio y cambia los precios", r);
r = await mau.json(`/api/portal/productos/${ID}`, { metodo: "PUT", json: { producto: { ...PRODUCTO, ventaEmpresas: true, ventaDomicilio: true, precioNeto: 850, precioDomicilio: 1000 }, version } });
esperar(r.estado === 409 && /cambió mientras lo editabas/.test(r.error ?? ""), "un cambio sobre la versión vieja pide recargar (no pisa el cambio anterior)", r);
esperar(sql(`select string_agg(campo||':'||coalesce(valor_anterior::text,'-')||'>'||valor_nuevo||':'||(cambiado_por is not null), ',' order by id) from cambios_precio_producto where producto_id = '${ID}'`)
  === "precio_neto:->700:true,precio_domicilio:->900:true,precio_neto:700>800:true,precio_domicilio:900>1000:true",
  "historial: valor anterior, nuevo y usuario de cada precio");
h = await mau.html(`/portal/productos/${ID}`);
esperar(h.estado === 200 && h.texto.includes("Historial de precios") && h.texto.includes("Mauricio"), "el detalle muestra el historial con el usuario responsable");
h = await vis.html("/catalogo");
esperar(h.texto.includes("Botella 500 ml"), "publicado: aparece en el catálogo de empresas");
h = await vis.html("/domicilio");
esperar(h.texto.includes("Botella 500 ml"), "publicado: aparece en el formulario a domicilio");
r = await vis.json("/api/cotizar", { metodo: "POST", json: { comuna: "Maipú", lineas: [{ productoId: "bot-500", cantidad: 12 }, { productoId: "bid-20", cantidad: 10 }], frecuencia: "puntual" } });
esperar(r.ok && r.cotizacion.lineas.find((l) => l.productoId === "bot-500")?.precioUnitarioNeto === 800, "el cotizador de empresas lo calcula en el servidor a $800 neto", r);

console.log("\n== 6. Pedidos con el producto nuevo ==");
const lineas = [{ productoId: "bot-500", cantidad: 4 }, { productoId: "bid-20", cantidad: 4 }];
r = await vis.json("/api/domicilio/cotizar", { metodo: "POST", json: { comuna: "Maipú", lineas } });
const TOTAL = r.total;
esperar(r.ok && TOTAL === 4 * 1000 + 4 * 2500, `vista previa a domicilio: total ${TOTAL}`, r);
r = await vis.json("/api/domicilio/pedidos", { metodo: "POST", json: { ...pedido("+56 9 5400 1001", lineas), totalMostrado: TOTAL - 400, abiertoMs: 20_000 } });
esperar(r.estado === 409 && /Los precios cambiaron/.test(r.error ?? ""), "si el total mostrado ya no es el vigente, se pide revisar y no se crea", r);
const web = pedido("+56 9 5400 1001", lineas);
r = await vis.json("/api/domicilio/pedidos", { metodo: "POST", json: { ...web, totalMostrado: TOTAL, abiertoMs: 20_000 } });
esperar(r.estado === 201 && r.total === TOTAL, "pedido web con el producto nuevo", r);
const NWEB = r.numero;
esperar(sql(`select l.nombre||'|'||l.presentacion||'|'||l.precio_unitario_final from lineas_pedido_domicilio l join pedidos_domicilio p on p.id = l.pedido_id where p.numero = '${NWEB}' and l.sku = 'BOT-500'`) === "Botella 500 ml|500 ml|1000",
  "la línea guarda nombre, presentación y precio del momento");
r = await v1.json("/api/ventas/pedidos", { metodo: "POST", json: { ...pedido("+56 9 5400 1002", lineas), totalMostrado: TOTAL } });
esperar(r.estado === 201, "pedido de vendedor con el producto nuevo", r);
const NV = r.numero;
const V1 = sql("select id from vendedores where correo = 'vendedor1@example.com'");
r = await mau.json("/api/portal/pedidos", { metodo: "POST", json: { ...pedido("+56 9 5400 1003", lineas), totalMostrado: TOTAL, ventaAtribuidaA: V1 } });
esperar(r.estado === 201, "pedido de Mauricio atribuido al vendedor con el producto nuevo", r);
const NM = r.numero;
const neto = (n) => Number(sql(`select neto from pedidos_domicilio where numero = '${n}'`));
esperar(Number(sql(`select monto from comisiones c join pedidos_domicilio p on p.id = c.pedido_id where p.numero = '${NV}'`)) === Math.round(neto(NV) * 0.2)
  && Number(sql(`select monto from comisiones c join pedidos_domicilio p on p.id = c.pedido_id where p.numero = '${NM}'`)) === Math.round(neto(NM) * 0.2),
  "comisiones del 20 % sobre el neto, como antes");
esperar(sql(`select sum(cantidad * unidades_carga) from lineas_pedido_domicilio l join pedidos_domicilio p on p.id = l.pedido_id where p.numero = '${NV}'`) === "4.20",
  "la carga de reparto usa las unidades de carga del producto (4 × 0,05 + 4)");

console.log("\n== 7. Cotización de empresa con el producto nuevo ==");
const idNunoa = sql("select id from empresas where razon_social = 'Ñuñoa Agua Limitada' limit 1");
r = await mau.json("/api/portal/cotizaciones", { metodo: "POST", json: { empresaId: idNunoa } });
const idCot = r.id;
r = await mau.json(`/api/portal/cotizaciones/${idCot}`, { metodo: "PUT", json: { borrador: { lineas: [{ productoId: "bid-20", cantidad: 10 }, { productoId: "bot-500", cantidad: 24 }], comuna: "Ñuñoa", direccion: "Irarrázaval 1234" } } });
const TCOT = r.calculo?.cotizacion?.total;
esperar(r.ok && TCOT === Math.round((10 * 2500 + 24 * 800) * 1.19), `borrador con el producto nuevo: total ${TCOT} calculado en el servidor`, r.calculo);
h = await mau.html(`/portal/cotizaciones/${idCot}`);
esperar(h.texto.includes("Botella 500 ml") && !h.texto.includes("Botella 500 ml (500 ml)"), "el editor de cotizaciones ofrece el producto (sin repetir la presentación que ya está en el nombre)");
version = sql(`select to_json(actualizado_en)#>>'{}' from productos where id = '${ID}'`);
await mau.json(`/api/portal/productos/${ID}`, { metodo: "PUT", json: { producto: { ...PRODUCTO, ventaEmpresas: true, ventaDomicilio: true, precioNeto: 900, precioDomicilio: 1000 }, version } });
r = await mau.json(`/api/portal/cotizaciones/${idCot}/emitir`, { metodo: "POST", json: { confirmar: true, totalVisto: TCOT } });
esperar(r.estado === 409 && /cambiaron/.test(r.error ?? ""), "si el precio cambió desde que se vio, emitir pide revisar", r);
const TCOT2 = Math.round((10 * 2500 + 24 * 900) * 1.19);
r = await mau.json(`/api/portal/cotizaciones/${idCot}/emitir`, { metodo: "POST", json: { confirmar: true, totalVisto: TCOT2 } });
esperar(r.ok && /^COT-/.test(r.folio), "con el total vigente se emite", r);
esperar(sql(`select (snapshot -> 'lineas' -> 1 ->> 'precioUnitarioNeto') || '|' || (snapshot -> 'lineas' -> 1 ->> 'presentacion') || '|' || total from cotizaciones where id = '${idCot}'`) === `900|500 ml|${TCOT2}`,
  "la copia emitida guarda precio, presentación y total");

console.log("\n== 8. Cambiar precio y deshabilitar no altera lo registrado ==");
version = sql(`select to_json(actualizado_en)#>>'{}' from productos where id = '${ID}'`);
await mau.json(`/api/portal/productos/${ID}`, { metodo: "PUT", json: { producto: { ...PRODUCTO, nombre: "Botella renombrada", ventaEmpresas: true, ventaDomicilio: true, precioNeto: 1500, precioDomicilio: 2000 }, version } });
r = await mau.json(`/api/portal/productos/${ID}/estado`, { metodo: "POST", json: { activo: false } });
esperar(r.ok && !r.sinCambios, "el propietario deshabilita el producto", r);
r = await mau.json(`/api/portal/productos/${ID}/estado`, { metodo: "POST", json: { activo: false } });
esperar(r.ok && r.sinCambios, "deshabilitar dos veces no hace nada", r);
esperar(sql(`select total from pedidos_domicilio where numero = '${NWEB}'`) === String(TOTAL)
  && sql(`select (snapshot -> 'lineas' -> 1 ->> 'precioUnitarioNeto') || '|' || total from cotizaciones where id = '${idCot}'`) === `900|${TCOT2}`
  && Number(sql(`select monto from comisiones c join pedidos_domicilio p on p.id = c.pedido_id where p.numero = '${NV}'`)) === Math.round(neto(NV) * 0.2),
  "pedidos, cotización emitida y comisiones conservan sus valores");
const pdf = await mau.pedir(`/api/portal/cotizaciones/${idCot}/pdf`);
const txt = execFileSync("pdftotext", ["-layout", "-", "-"], { input: Buffer.from(await pdf.arrayBuffer()) }).toString();
esperar(pdf.status === 200 && txt.includes("Botella 500 ml") && !txt.includes("renombrada"), "el PDF emitido muestra el nombre y precio de la emisión");
const idWeb = sql(`select id from pedidos_domicilio where numero = '${NWEB}'`);
h = await mau.html(`/portal/pedidos/${idWeb}`);
esperar(h.texto.includes("Botella 500 ml") && !h.texto.includes("renombrada"), "el pedido histórico sigue mostrando el producto como se vendió");
h = await vis.html("/catalogo");
const h2 = await vis.html("/domicilio");
esperar(!h.texto.includes("Botella renombrada") && !h2.texto.includes("Botella renombrada"), "deshabilitado: deja de ofrecerse en empresas y domicilio");
r = await vis.json("/api/domicilio/pedidos", { metodo: "POST", json: { ...pedido("+56 9 5400 1004", lineas), abiertoMs: 20_000 } });
esperar(r.estado === 400 && /no disponible/i.test(r.error ?? ""), "un pedido nuevo con el producto deshabilitado se rechaza", r);
r = await vis.json("/api/domicilio/pedidos", { metodo: "POST", json: { ...web, totalMostrado: TOTAL, abiertoMs: 20_000 } });
esperar(r.estado === 200 && r.repetido && r.numero === NWEB, "reintentar un pedido ya creado devuelve el mismo pedido", r);
esperar(sql(`select count(*) from auditoria where entidad_id = '${ID}' and accion in ('actualizar_producto', 'deshabilitar_producto')`) === "4", "cada cambio administrativo queda en la auditoría");

console.log("\n== 9. Categoría nueva ==");
r = await mau.json("/api/portal/categorias", { metodo: "POST", json: { codigo: "botellones", nombre: "Botellones", cuentaMinimo: true, activa: true, orden: 15 } });
esperar(r.ok && sql("select nombre||'|'||cuenta_minimo_bidones from categorias_producto where codigo = 'botellones'") === "Botellones|true", "el propietario crea una categoría", r);
r = await v1.json("/api/portal/categorias", { metodo: "POST", json: { codigo: "pirata", nombre: "Pirata", cuentaMinimo: true, activa: true, orden: 1 } });
esperar(r.estado === 403 && sql("select count(*) from categorias_producto where codigo = 'pirata'") === "0", "un vendedor no crea categorías", r);

if (CAPTURAS) {
  console.log("\n== Capturas ==");
  mkdirSync(CAPTURAS, { recursive: true });
  const { chromium } = createRequire(import.meta.url)("playwright");
  const nav = await chromium.launch();
  const cookies = [...mau.cookies].map(([name, value]) => ({ name, value, url: APP }));
  for (const [nombre, ruta, ancho] of [["productos", "/portal/productos", 1280], ["nuevo", "/portal/productos/nuevo", 1280], ["detalle", `/portal/productos/${ID}`, 1280],
    ["filtro", "/portal/productos?estado=deshabilitados", 1280], ["productos-movil", "/portal/productos", 390], ["nuevo-movil", "/portal/productos/nuevo", 390]]) {
    const ctx = await nav.newContext({ viewport: { width: ancho, height: 900 } });
    await ctx.addCookies(cookies);
    const pg = await ctx.newPage();
    await pg.goto(APP + ruta, { waitUntil: "networkidle" });
    await pg.screenshot({ path: `${CAPTURAS}/${nombre}.png`, fullPage: true });
    await ctx.close();
  }
  await nav.close();
  console.log(`capturas en ${CAPTURAS}`);
}

console.log(`\n${total - fallas}/${total} verificaciones correctas (etapa 5.4: productos)`);
process.exit(fallas ? 1 : 0);
