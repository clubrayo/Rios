// Pasarela mínima que imita las rutas de Supabase para pruebas locales:
//   /auth/v1/*  -> Supabase Auth (GoTrue)
//   /rest/v1/*  -> PostgREST
import http from "node:http";

const PUERTO = Number(process.env.PUERTO_PASARELA ?? 54321);
const AUTH = process.env.URL_AUTH ?? "http://127.0.0.1:9999";
const REST = process.env.URL_REST ?? "http://127.0.0.1:54331";

http
  .createServer((req, res) => {
    const destino = req.url.startsWith("/auth/v1") ? AUTH + req.url.slice(8) : req.url.startsWith("/rest/v1") ? REST + req.url.slice(8) : null;
    if (!destino) {
      res.writeHead(404).end();
      return;
    }
    const u = new URL(destino);
    const headers = { ...req.headers, host: u.host };
    const p = http.request(u, { method: req.method, headers }, (r) => {
      res.writeHead(r.statusCode ?? 502, r.headers);
      r.pipe(res);
    });
    p.on("error", (e) => res.writeHead(502).end(String(e)));
    req.pipe(p);
  })
  .listen(PUERTO, "127.0.0.1", () => console.log(`pasarela en http://127.0.0.1:${PUERTO}`));
