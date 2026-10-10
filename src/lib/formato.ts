/** CLP sin decimales: 29750 => "$29.750" */
export function clp(n: number): string {
  return "$" + Math.round(n).toLocaleString("es-CL", { maximumFractionDigits: 0 });
}

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const DIAS = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"];

/** "2026-10-08" => "jueves 8 de octubre" */
export function fechaLarga(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return `${DIAS[(dow + 6) % 7]} ${d} de ${MESES[m - 1]}`;
}

/** "+56985006457" => "+56 9 8500 6457" */
export function telefonoChile(t: string): string {
  const d = t.replace(/\D/g, "");
  const m = d.match(/^56(9)(\d{4})(\d{4})$/);
  return m ? `+56 ${m[1]} ${m[2]} ${m[3]}` : t;
}

/** "2026-10-09" => "9 de octubre de 2026" */
export function fechaConAnio(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  return `${d} de ${MESES[m - 1]} de ${y}`;
}
