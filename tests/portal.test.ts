import { describe, expect, it, vi } from "vitest";
import { decidirAcceso, destinoSeguro } from "@/lib/auth/acceso";
import { esquemaContacto, esquemaContactoEdicion, pareceRut } from "@/lib/portal/contactos";
import { configSupabase } from "@/lib/supabase/config";
import { correoValido, cuerpoCorreo, proveedorCorreoConfigurado, proveedorResend } from "@/lib/correo/proveedor";

describe("decisión de acceso al portal", () => {
  it("sin Supabase configurado, nadie entra (falla cerrado)", () => {
    expect(decidirAcceso({ configurado: false, userId: "u", esPropietario: true })).toMatchObject({ permitido: false, estado: 503 });
  });
  it("sin sesión responde 401", () => {
    expect(decidirAcceso({ configurado: true, userId: null, esPropietario: false })).toMatchObject({ permitido: false, estado: 401 });
  });
  it("un usuario registrado que no es propietario recibe 403", () => {
    expect(decidirAcceso({ configurado: true, userId: "cliente", esPropietario: false })).toMatchObject({ permitido: false, estado: 403 });
  });
  it("solo el propietario con sesión entra", () => {
    expect(decidirAcceso({ configurado: true, userId: "mauricio", esPropietario: true })).toEqual({ permitido: true });
  });
  it("evita redirecciones a otros sitios tras el ingreso", () => {
    expect(destinoSeguro("/portal/clientes", "/cuenta")).toBe("/portal/clientes");
    expect(destinoSeguro("https://malicioso.cl", "/cuenta")).toBe("/cuenta");
    expect(destinoSeguro("//malicioso.cl", "/cuenta")).toBe("/cuenta");
    expect(destinoSeguro("/\\malicioso.cl", "/cuenta")).toBe("/cuenta");
    expect(destinoSeguro(null, "/cuenta")).toBe("/cuenta");
  });
  it("la configuración de ejemplo no cuenta como Supabase configurado", () => {
    expect(configSupabase({})).toBeNull();
    expect(configSupabase({ NEXT_PUBLIC_SUPABASE_URL: "https://xxxxxxxx.supabase.co", NEXT_PUBLIC_SUPABASE_ANON_KEY: "a" })).toBeNull();
    expect(configSupabase({ NEXT_PUBLIC_SUPABASE_URL: "https://abc.supabase.co", NEXT_PUBLIC_SUPABASE_ANON_KEY: "clave" })).toEqual({ url: "https://abc.supabase.co", anonKey: "clave" });
  });
});

describe("contactos del directorio", () => {
  it("acepta un contacto preliminar solo con nombre y canal", () => {
    const r = esquemaContacto.safeParse({ canal_origen: "whatsapp", tipo: "persona", nombre_contacto: "Juan Pérez" });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data).toMatchObject({ rut: null, correo: null, telefono: null });
  });
  it("normaliza el RUT con o sin puntos y guion, y rechaza dígitos verificadores incorrectos", () => {
    for (const rut of ["15.123.456-9", "15123456-9", "151234569", " 15.123.456-9 "]) {
      const r = esquemaContacto.safeParse({ canal_origen: "telefono", razon_social: "X", rut });
      expect(r.success && r.data.rut).toBe("15123456-9");
    }
    expect(esquemaContacto.safeParse({ canal_origen: "telefono", razon_social: "X", rut: "15.123.456-1" }).success).toBe(false);
  });
  it("exige nombre o razón social, canal válido y no acepta campos extra", () => {
    expect(esquemaContacto.safeParse({ canal_origen: "whatsapp" }).success).toBe(false);
    expect(esquemaContacto.safeParse({ canal_origen: "fax", nombre_contacto: "X" }).success).toBe(false);
    expect(esquemaContacto.safeParse({ canal_origen: "web", nombre_contacto: "X", credito_autorizado: true }).success).toBe(false);
    expect(esquemaContactoEdicion.safeParse({ canal_origen: "web" }).success).toBe(false);
    // Zod 4: una edición parcial no debe aplicar el tipo por defecto ni vaciar campos no enviados.
    expect(esquemaContactoEdicion.parse({ telefono: "+56 9 1111 2222" })).toEqual({ telefono: "+56 9 1111 2222" });
    expect(esquemaContacto.parse({ canal_origen: "web", nombre_contacto: "X" }).tipo).toBe("empresa");
  });
  it("normaliza el correo y valida su formato", () => {
    const r = esquemaContacto.safeParse({ canal_origen: "correo", nombre_contacto: "X", correo: "Compras@Empresa.CL" });
    expect(r.success && r.data.correo).toBe("compras@empresa.cl");
    expect(esquemaContacto.safeParse({ canal_origen: "correo", nombre_contacto: "X", correo: "no-es-correo" }).success).toBe(false);
  });
  it("reconoce búsquedas que parecen RUT", () => {
    expect(pareceRut("76.000.001-9")).toBe(true);
    expect(pareceRut("760000019")).toBe(true);
    expect(pareceRut("12.345.678-K")).toBe(true);
    expect(pareceRut("Juan")).toBe(false);
    expect(pareceRut("12")).toBe(false);
  });
});

describe("envío por correo", () => {
  const mensaje = { para: "compras@cliente.cl", asunto: "Cotización", texto: "Hola", html: "<p>Hola</p>", adjuntos: [{ nombre: "c.pdf", contenido: new Uint8Array([37, 80, 68, 70]) }] };

  it("sin configuración no hay proveedor (el portal ofrece envío manual)", () => {
    expect(proveedorCorreoConfigurado({})).toBeNull();
    expect(proveedorCorreoConfigurado({ CORREO_PROVEEDOR: "resend", CORREO_REMITENTE: "a@b.cl" })).toBeNull();
  });
  it("informa éxito solo si el proveedor devuelve un identificador", async () => {
    const f = vi.fn().mockResolvedValue(new Response(JSON.stringify({ id: "msg_123" }), { status: 200 }));
    const p = proveedorResend("clave", "Ríos <ventas1@riosdemanantiales.cl>", null, f);
    expect(await p.enviar(mensaje)).toEqual({ ok: true, id: "msg_123" });
    const [url, init] = f.mock.calls[0]!;
    expect(url).toBe("https://api.resend.com/emails");
    const cuerpo = JSON.parse(init.body);
    expect(cuerpo.to).toEqual(["compras@cliente.cl"]);
    expect(cuerpo.attachments[0]).toEqual({ filename: "c.pdf", content: "JVBERg==" });
    expect(init.headers.Authorization).toBe("Bearer clave");
  });
  it("un rechazo o una caída del proveedor se informa como fallo", async () => {
    const rechazo = vi.fn().mockResolvedValue(new Response(JSON.stringify({ message: "Dominio no verificado" }), { status: 403 }));
    expect(await proveedorResend("k", "a@b.cl", null, rechazo).enviar(mensaje)).toEqual({ ok: false, error: "Dominio no verificado" });
    const caida = vi.fn().mockRejectedValue(new Error("timeout"));
    expect(await proveedorResend("k", "a@b.cl", null, caida).enviar(mensaje)).toEqual({ ok: false, error: "timeout" });
    const sinId = vi.fn().mockResolvedValue(new Response("{}", { status: 200 }));
    expect((await proveedorResend("k", "a@b.cl", null, sinId).enviar(mensaje)).ok).toBe(false);
  });
  it("el cuerpo del correo escapa el HTML escrito por el usuario", () => {
    const { html, texto } = cuerpoCorreo("Hola <script>alert(1)</script>\n\nSaludos", "Ríos de Manantiales");
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
    expect(texto).toContain("Ríos de Manantiales");
  });
  it("valida direcciones de correo", () => {
    expect(correoValido("compras@cliente.cl")).toBe(true);
    expect(correoValido("compras@")).toBe(false);
  });
});
