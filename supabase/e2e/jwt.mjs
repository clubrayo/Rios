// Genera claves anon y service_role (JWT HS256) para la pila local.
import crypto from "node:crypto";
const [secreto, rol] = process.argv.slice(2);
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const ahora = Math.floor(Date.now() / 1000);
const cuerpo = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ iss: "supabase-local", role: rol, iat: ahora, exp: ahora + 60 * 60 * 24 * 365 })}`;
process.stdout.write(`${cuerpo}.${crypto.createHmac("sha256", secreto).update(cuerpo).digest("base64url")}`);
