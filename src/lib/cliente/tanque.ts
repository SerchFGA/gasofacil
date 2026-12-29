// Ajuste de litros del componente Tanque.
// Va aparte del componente porque Astro solo manda su <script> si el componente se pinta, y en el
// municipio puede aparecer después, al cambiar de combustible sin recargar.
import { pesos } from '../presentacion';

const LLAVE = 'gasofacil:litros';
const guardado = () => {
  try {
    return Number(localStorage.getItem(LLAVE)) || null;
  } catch {
    return null; // Navegación privada sin almacenamiento: se queda el valor de referencia.
  }
};
function calcular(litros: number) {
  document.querySelectorAll<HTMLElement>('[data-tanque]').forEach((t) => {
    const pon = (sel: string, texto: string) => {
      const nodo = t.querySelector(sel);
      if (nodo) nodo.textContent = texto;
    };
    pon('[data-litros]', String(litros));
    pon('[data-total]', pesos(Number(t.dataset.centavos) * litros));
    pon('[data-dif-total]', pesos(Math.abs(Number(t.dataset.dif)) * litros));
    const control = t.querySelector('input')!;
    control.value = String(litros);
    control.setAttribute('aria-valuetext', `${litros} litros`);
  });
}
const recordar = () => {
  const l = guardado();
  if (l) calcular(l);
};
document.addEventListener('input', (e) => {
  const control = e.target as HTMLInputElement;
  if (!control.closest('[data-tanque]')) return;
  calcular(Number(control.value));
  try {
    localStorage.setItem(LLAVE, control.value);
  } catch {
    // Sin almacenamiento el ajuste vale solo en esta página.
  }
});
document.addEventListener('gasofacil:vista', recordar);
recordar();
