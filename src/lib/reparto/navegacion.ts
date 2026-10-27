/** Enlaces para abrir una parada en una aplicación de navegación (no requieren clave de API). */
export interface DestinoNavegacion {
  lat: number | null;
  lng: number | null;
  direccion: string;
  comuna: string;
}

const texto = (d: DestinoNavegacion) => `${d.direccion}, ${d.comuna}, Región Metropolitana, Chile`;

export function enlaceGoogleMaps(d: DestinoNavegacion): string {
  const destino = d.lat !== null && d.lng !== null ? `${d.lat},${d.lng}` : texto(d);
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destino)}&travelmode=driving`;
}

export function enlaceWaze(d: DestinoNavegacion): string {
  return d.lat !== null && d.lng !== null
    ? `https://waze.com/ul?ll=${encodeURIComponent(`${d.lat},${d.lng}`)}&navigate=yes`
    : `https://waze.com/ul?q=${encodeURIComponent(texto(d))}&navigate=yes`;
}

export function enlaceTelefono(t: string): string {
  return `tel:${t.replace(/[^\d+]/g, "")}`;
}
