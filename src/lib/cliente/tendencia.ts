// Recorrido de la gráfica del componente Tendencia.
// Va aparte del componente porque Astro solo manda su <script> si el componente se pinta, y en el
// municipio puede aparecer después, al cambiar de combustible sin recargar.
// Recorrer la línea con el dedo o el ratón: el punto salta al día más cercano y dice su precio.
type Punto = { x: number; y: number; t: string };
const mostrar = (caja: HTMLElement, p: Punto, texto: string) => {
  const punto = caja.querySelector('circle')!;
  const guia = caja.querySelector('.guia')!;
  punto.setAttribute('cx', String(p.x));
  punto.setAttribute('cy', String(p.y));
  guia.setAttribute('x1', String(p.x));
  guia.setAttribute('x2', String(p.x));
  caja.querySelector('.punto')!.textContent = texto;
  caja.classList.toggle('activa', texto !== '');
};
const recorrer = (e: PointerEvent) => {
  const svg = (e.target as Element).closest<SVGSVGElement>('[data-serie] svg');
  if (!svg) return;
  const caja = svg.closest<HTMLElement>('[data-serie]')!;
  const serie = JSON.parse(caja.dataset.serie!) as Punto[];
  const r = svg.getBoundingClientRect();
  const x = ((e.clientX - r.left) / r.width) * svg.viewBox.baseVal.width + svg.viewBox.baseVal.x;
  const p = serie.reduce((a, b) => (Math.abs(b.x - x) < Math.abs(a.x - x) ? b : a));
  mostrar(caja, p, p.t);
};
document.addEventListener('pointermove', recorrer);
document.addEventListener('pointerdown', recorrer);
document.addEventListener('pointerout', (e) => {
  const caja = (e.target as Element).closest<HTMLElement>('[data-serie]');
  if (!caja || caja.contains(e.relatedTarget as Node | null)) return;
  const serie = JSON.parse(caja.dataset.serie!) as Punto[];
  mostrar(caja, serie.at(-1)!, '');
});

export {};
