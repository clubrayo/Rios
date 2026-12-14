"use client";

import { useState } from "react";
import { enviarJson } from "@/lib/http-cliente";
import { telefonoWhatsApp } from "@/lib/chile/telefono";
import { clp } from "@/lib/formato";
import type { EstadoCotizacion } from "@/lib/cotizacion-formal/tipos";

interface Props {
  id: string;
  folio: string;
  revision: number;
  estado: EstadoCotizacion;
  total: number;
  destinatario: { nombre: string; correo: string | null; telefono: string | null };
  correoConfigurado: boolean;
  puedeCorregir: boolean;
  nombreArchivo: string;
}

type Mensaje = { ok: boolean; texto: string } | null;

export function AccionesEmitida(p: Props) {
  const [msg, setMsg] = useState<Mensaje>(null);
  const [confirmarEnvio, setConfirmarEnvio] = useState(false);
  const [canal, setCanal] = useState<"whatsapp" | "correo" | "presencial" | "otro">("whatsapp");
  const [nota, setNota] = useState("");
  const [confirmado, setConfirmado] = useState(false);
  const [correo, setCorreo] = useState({ para: p.destinatario.correo ?? "", asunto: `Cotización ${p.folio}${p.revision > 1 ? ` rev. ${p.revision}` : ""} · Ríos de Manantiales`, mensaje: `Hola ${p.destinatario.nombre}:\n\nAdjunto la cotización ${p.folio} por un total de ${clp(p.total)} IVA incluido.\n\nQuedo atento a tus comentarios.` });
  const [confirmarCorreo, setConfirmarCorreo] = useState(false);
  const [enviandoCorreo, setEnviandoCorreo] = useState(false);
  const vigente = ["emitida", "enviada"].includes(p.estado);
  const wa = telefonoWhatsApp(p.destinatario.telefono);
  const base = `/api/portal/cotizaciones/${p.id}`;

  async function compartir() {
    setMsg(null);
    const res = await fetch(`${base}/pdf?descargar=1`, { credentials: "same-origin" });
    if (!res.ok) return setMsg({ ok: false, texto: "No se pudo obtener el PDF." });
    const archivo = new File([await res.blob()], p.nombreArchivo, { type: "application/pdf" });
    if (typeof navigator !== "undefined" && navigator.canShare?.({ files: [archivo] })) {
      try {
        await navigator.share({ files: [archivo], title: p.nombreArchivo });
        await enviarJson(`${base}/eventos`, "POST", { tipo: "pdf_compartido", detalle: { via: "compartir del sistema" } });
        setMsg({ ok: true, texto: "Se abrió el menú para compartir. Esto no confirma que el cliente lo recibió." });
        setConfirmarEnvio(true);
      } catch {
        setMsg({ ok: false, texto: "Se canceló el envío." });
      }
      return;
    }
    // Sin "compartir" del sistema (computador): se descarga el archivo para adjuntarlo a mano.
    const url = URL.createObjectURL(archivo);
    const a = document.createElement("a");
    a.href = url;
    a.download = p.nombreArchivo;
    a.click();
    URL.revokeObjectURL(url);
    setMsg({ ok: true, texto: "PDF descargado. Adjúntalo en WhatsApp: el enlace de WhatsApp no puede adjuntar archivos por sí solo." });
  }

  async function abrirWhatsApp() {
    if (!wa) return;
    const texto = `Hola ${p.destinatario.nombre}, te envío la cotización ${p.folio} de Ríos de Manantiales por ${clp(p.total)} IVA incluido. Adjunto el PDF.`;
    window.open(`https://wa.me/${wa}?text=${encodeURIComponent(texto)}`, "_blank", "noopener");
    await enviarJson(`${base}/eventos`, "POST", { tipo: "whatsapp_abierto", detalle: { numero: wa } });
    setCanal("whatsapp");
    setConfirmarEnvio(true);
  }

  async function marcarEnviada() {
    const r = await enviarJson(`${base}/estado`, "POST", { estado: "enviada", canal, confirmado: true, nota: nota || null });
    if (!r.datos.ok) return setMsg({ ok: false, texto: r.datos.error ?? "No se pudo registrar el envío." });
    window.location.reload();
  }

  async function responder(estado: "aceptada" | "rechazada") {
    const aviso = estado === "aceptada" ? " Se creará el pedido de reparto en la fecha indicada; si no tiene fecha o le falta un dato, quedará por programar." : "";
    if (!window.confirm(`¿Marcar la cotización como ${estado}?${aviso}`)) return;
    const r = await enviarJson(`${base}/estado`, "POST", { estado });
    if (!r.datos.ok) return setMsg({ ok: false, texto: r.datos.error ?? "No se pudo cambiar el estado." });
    window.location.reload();
  }

  async function corregir() {
    if (!window.confirm("Se creará una revisión en borrador con el mismo folio. La versión actual se mantiene hasta que emitas la revisión. ¿Continuar?")) return;
    const r = await enviarJson<{ id?: string }>(`${base}/revision`, "POST");
    if (!r.datos.ok) return setMsg({ ok: false, texto: r.datos.error ?? "No se pudo crear la revisión." });
    window.location.assign(`/portal/cotizaciones/${r.datos.id}`);
  }

  async function enviarCorreo() {
    setEnviandoCorreo(true);
    const r = await enviarJson(`${base}/correo`, "POST", { ...correo, confirmar: true });
    setEnviandoCorreo(false);
    if (!r.datos.ok) return setMsg({ ok: false, texto: r.datos.error ?? "El correo no se envió." });
    window.location.reload();
  }

  return (
    <div className="space-y-4">
      {msg && <p role={msg.ok ? "status" : "alert"} className={`rounded-lg px-3 py-2 text-sm ${msg.ok ? "bg-celeste" : "bg-error-fondo text-error"}`}>{msg.texto}</p>}

      <section className="rounded-xl border border-celeste-borde bg-white p-5">
        <h2 className="text-xl font-bold">Documento</h2>
        <div className="mt-3 flex flex-wrap gap-2">
          <a href={`${base}/pdf`} target="_blank" rel="noopener" className="boton boton-secundario">Ver PDF</a>
          <a href={`${base}/pdf?descargar=1`} className="boton boton-secundario">Descargar PDF</a>
        </div>
        <p className="mt-2 text-xs text-marino-suave">El PDF solo se puede abrir con tu sesión. No hay enlaces públicos.</p>
      </section>

      {vigente && (
        <section className="rounded-xl border border-celeste-borde bg-white p-5">
          <h2 className="text-xl font-bold">Enviar al cliente</h2>
          <p className="mt-1 text-sm text-marino-suave">Descargar el PDF o abrir WhatsApp no cambia el estado. Queda como “Enviada” solo cuando lo confirmas o cuando el proveedor de correo confirma el envío.</p>

          <h3 className="mt-4 font-semibold">WhatsApp</h3>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className="boton boton-whatsapp" onClick={compartir}>Compartir PDF</button>
            <button type="button" className="boton boton-whatsapp" onClick={abrirWhatsApp} disabled={!wa}>Abrir chat de WhatsApp</button>
          </div>
          <p className="mt-1 text-xs text-marino-suave">
            {wa ? "En el celular, “Compartir PDF” permite elegir WhatsApp y adjunta el archivo. En el computador se descarga para adjuntarlo a mano." : "El contacto no tiene un móvil chileno registrado."}
          </p>

          <h3 className="mt-5 font-semibold">Correo</h3>
          {p.correoConfigurado ? (
            <div className="mt-2 space-y-2">
              <label className="block text-sm">Para<input className="campo mt-1" type="email" value={correo.para} onChange={(e) => { setCorreo({ ...correo, para: e.target.value }); setConfirmarCorreo(false); }} /></label>
              <label className="block text-sm">Asunto<input className="campo mt-1" value={correo.asunto} onChange={(e) => setCorreo({ ...correo, asunto: e.target.value })} /></label>
              <label className="block text-sm">Mensaje<textarea className="campo mt-1 min-h-28" value={correo.mensaje} onChange={(e) => setCorreo({ ...correo, mensaje: e.target.value })} /></label>
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" className="mt-0.5 h-5 w-5" checked={confirmarCorreo} onChange={(e) => setConfirmarCorreo(e.target.checked)} />
                Confirmo que quiero enviar el PDF a {correo.para || "este correo"}.
              </label>
              <button type="button" className="boton boton-primario" disabled={!confirmarCorreo || !correo.para || enviandoCorreo} onClick={enviarCorreo}>{enviandoCorreo ? "Enviando…" : "Enviar correo"}</button>
            </div>
          ) : (
            <p className="mt-1 text-sm text-marino-suave">El envío directo por correo no está configurado. Descarga el PDF y envíalo desde tu correo; después confirma el envío.</p>
          )}

          <h3 className="mt-5 font-semibold">Confirmar envío manual</h3>
          {!confirmarEnvio ? (
            <button type="button" className="boton boton-secundario mt-2" onClick={() => setConfirmarEnvio(true)}>Ya la envié</button>
          ) : (
            <div className="mt-2 space-y-2 rounded-lg bg-celeste p-3">
              <label className="block text-sm">Canal
                <select className="campo mt-1" value={canal} onChange={(e) => setCanal(e.target.value as typeof canal)}>
                  <option value="whatsapp">WhatsApp</option>
                  <option value="correo">Correo (enviado por mí)</option>
                  <option value="presencial">En persona</option>
                  <option value="otro">Otro</option>
                </select>
              </label>
              <label className="block text-sm">Nota (opcional)<input className="campo mt-1" maxLength={300} value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Ej.: enviada al +56 9 1234 5678" /></label>
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" className="mt-0.5 h-5 w-5" checked={confirmado} onChange={(e) => setConfirmado(e.target.checked)} />
                Confirmo que envié el PDF al cliente.
              </label>
              <button type="button" className="boton boton-primario" disabled={!confirmado} onClick={marcarEnviada}>Marcar como enviada</button>
            </div>
          )}
        </section>
      )}

      <section className="rounded-xl border border-celeste-borde bg-white p-5">
        <h2 className="text-xl font-bold">Respuesta y correcciones</h2>
        <div className="mt-3 flex flex-wrap gap-2">
          {vigente && <button type="button" className="boton boton-secundario" onClick={() => responder("aceptada")}>Aceptada</button>}
          {vigente && <button type="button" className="boton boton-secundario" onClick={() => responder("rechazada")}>Rechazada</button>}
          {p.puedeCorregir && <button type="button" className="boton boton-secundario" onClick={corregir}>Corregir (crear revisión)</button>}
        </div>
        {!vigente && !p.puedeCorregir && <p className="mt-2 text-sm text-marino-suave">Esta cotización ya no admite cambios.</p>}
      </section>
    </div>
  );
}
