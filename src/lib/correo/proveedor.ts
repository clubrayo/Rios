/**
 * Envío de correo desde el servidor con un proveedor configurable.
 * Hoy existe el adaptador de Resend (API HTTP). Si no hay proveedor
 * configurado, el portal ofrece solo descargar el PDF y enviarlo a mano.
 */
export interface Adjunto {
  nombre: string;
  contenido: Uint8Array;
}

export interface MensajeCorreo {
  para: string;
  asunto: string;
  texto: string;
  html: string;
  adjuntos: Adjunto[];
}

export type ResultadoEnvio = { ok: true; id: string } | { ok: false; error: string };

export interface ProveedorCorreo {
  nombre: string;
  remitente: string;
  enviar(m: MensajeCorreo): Promise<ResultadoEnvio>;
}

type Fetch = typeof fetch;

export function proveedorResend(apiKey: string, remitente: string, responderA: string | null, f: Fetch = fetch): ProveedorCorreo {
  return {
    nombre: "resend",
    remitente,
    async enviar(m) {
      try {
        const res = await f("https://api.resend.com/emails", {
          method: "POST",
          headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            from: remitente,
            to: [m.para],
            reply_to: responderA ?? undefined,
            subject: m.asunto,
            text: m.texto,
            html: m.html,
            attachments: m.adjuntos.map((a) => ({ filename: a.nombre, content: Buffer.from(a.contenido).toString("base64") })),
          }),
          signal: AbortSignal.timeout(20_000),
        });
        const cuerpo = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
        if (!res.ok || !cuerpo.id) return { ok: false, error: cuerpo.message ?? `El proveedor respondió ${res.status}` };
        return { ok: true, id: cuerpo.id };
      } catch (e) {
        return { ok: false, error: e instanceof Error ? e.message : "Error de conexión con el proveedor de correo" };
      }
    },
  };
}

/** Lee la configuración. Devuelve null si el envío por correo no está habilitado. */
export function proveedorCorreoConfigurado(env: Record<string, string | undefined> = process.env, f: Fetch = fetch): ProveedorCorreo | null {
  const proveedor = (env.CORREO_PROVEEDOR ?? "ninguno").trim().toLowerCase();
  const remitente = env.CORREO_REMITENTE?.trim();
  if (proveedor === "resend" && env.RESEND_API_KEY?.trim() && remitente) {
    return proveedorResend(env.RESEND_API_KEY.trim(), remitente, env.CORREO_RESPONDER_A?.trim() || null, f);
  }
  return null;
}

const escapar = (t: string) => t.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Cuerpo del correo: texto escrito por Mauricio, sin HTML del usuario. */
export function cuerpoCorreo(mensaje: string, firma: string): { texto: string; html: string } {
  const texto = `${mensaje.trim()}\n\n${firma}`;
  const html = `<div style="font-family:Arial,sans-serif;font-size:14px;color:#0e2a5c;line-height:1.5">${escapar(mensaje.trim())
    .split(/\n{2,}/)
    .map((p) => `<p>${p.replace(/\n/g, "<br>")}</p>`)
    .join("")}<p style="color:#3d5279">${escapar(firma).replace(/\n/g, "<br>")}</p></div>`;
  return { texto, html };
}

export function correoValido(c: string): boolean {
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(c) && c.length <= 254;
}
