/**
 * Reduce una foto del comprobante antes de subirla (máx. 1600 px, JPEG). Los PDF y las
 * imágenes pequeñas se envían tal cual. Si el navegador no puede procesarla, se envía original.
 */
export async function prepararComprobante(archivo: File, maxBytes = 1_500_000): Promise<File> {
  if (!archivo.type.startsWith("image/") || archivo.size <= maxBytes) return archivo;
  try {
    const bmp = await createImageBitmap(archivo);
    const escala = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const lienzo = document.createElement("canvas");
    lienzo.width = Math.round(bmp.width * escala);
    lienzo.height = Math.round(bmp.height * escala);
    lienzo.getContext("2d")!.drawImage(bmp, 0, 0, lienzo.width, lienzo.height);
    const blob = await new Promise<Blob | null>((ok) => lienzo.toBlob(ok, "image/jpeg", 0.82));
    if (!blob || blob.size >= archivo.size) return archivo;
    return new File([blob], archivo.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" });
  } catch {
    return archivo;
  }
}
