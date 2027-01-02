// Cómo se dibuja una ruta sobre los contornos de los estados (T-021, RF-020). Lo usan el servidor
// (páginas de rutas) y el teléfono (calculadora), así que no toca el documento.
import { MAPA_ALTO, MAPA_ANCHO } from './mapa-estados';

export type Punto = [x: number, y: number];
export type Ancla = 'start' | 'middle' | 'end';
export interface Letrero {
  x: number;
  y: number;
  ancla: Ancla;
}
export interface Cuadro {
  /** El `viewBox`. */
  vista: string;
  ancho: number;
}
export interface DibujoRuta extends Cuadro {
  d: string;
  /** Radio de los puntos y tamaño de la letra, en unidades del mapa: se ven igual en todo acercamiento. */
  radio: number;
  letra: number;
  letreros: [Letrero, Letrero];
}

/** Ancho entre alto del recuadro. */
export const PROPORCION = 1.5;
/** El menor acercamiento: más cerca, los contornos simplificados ya no se reconocen. */
const ANCHO_MINIMO = 64;
/** Todo el país. */
export const PAIS: Cuadro = {
  vista: `-4 -4 ${MAPA_ANCHO + 8} ${MAPA_ALTO + 8}`,
  ancho: MAPA_ANCHO + 8,
};

const decima = (n: number) => Math.round(n * 10) / 10;

export function dibujarRuta(linea: Punto[]): DibujoRuta {
  const [xs, ys] = [linea.map((p) => p[0]), linea.map((p) => p[1])];
  const [izq, der] = [Math.min(...xs), Math.max(...xs)];
  const [arriba, abajo] = [Math.min(...ys), Math.max(...ys)];
  const ancho = Math.max((der - izq) * 1.4, (abajo - arriba) * 1.55 * PROPORCION, ANCHO_MINIMO);
  const alto = ancho / PROPORCION;
  const x0 = (izq + der - ancho) / 2;
  const y0 = (arriba + abajo - alto) / 2;
  const letra = ancho * 0.045;
  const radio = ancho * 0.014;
  const [de, a] = [linea[0]!, linea.at(-1)!];
  const letrero = (p: Punto, encima: boolean): Letrero => {
    const lado = (p[0] - x0) / ancho;
    return {
      x: decima(p[0]),
      y: decima(p[1] + (encima ? -radio * 2 : radio * 2 + letra * 0.75)),
      ancla: lado < 0.3 ? 'start' : lado > 0.7 ? 'end' : 'middle',
    };
  };
  // Cuánto de la línea quedaría debajo de un nombre. El largo no se sabe aquí: se cuenta con el de
  // uno largo («Ciudad de México»).
  const largo = letra * 9;
  const tapa = (l: Letrero) => {
    const desde = l.x - (l.ancla === 'start' ? 0 : l.ancla === 'end' ? largo : largo / 2);
    return linea.slice(1).reduce((suma, [x, y], i) => {
      const [px, py] = linea[i]!;
      const pasos = Math.ceil(Math.hypot(x - px, y - py) / radio);
      let dentro = 0;
      for (let k = 1; k <= pasos; k++) {
        const [qx, qy] = [px + ((x - px) * k) / pasos, py + ((y - py) * k) / pasos];
        if (qx > desde && qx < desde + largo && qy > l.y - letra && qy < l.y + radio) dentro++;
      }
      return suma + dentro;
    }, 0);
  };
  // El nombre de la ciudad de arriba va encima de su punto y el de la de abajo, debajo: así nunca
  // chocan. Si eso tapa el camino y las ciudades están lejos a lo ancho, se prueba del otro lado.
  const primero = de[1] <= a[1];
  const normales: [Letrero, Letrero] = [letrero(de, primero), letrero(a, !primero)];
  const libres = normales.map((normal, i) => {
    const otro = letrero(i === 0 ? de : a, i === 0 ? !primero : primero);
    return tapa(otro) < tapa(normal) ? otro : normal;
  }) as [Letrero, Letrero];
  const caben =
    Math.abs(de[0] - a[0]) > largo * 1.5 && Math.abs(libres[0].y - libres[1].y) >= letra;
  return {
    vista: [x0, y0, ancho, alto].map(decima).join(' '),
    ancho,
    d: linea.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${decima(x)} ${decima(y)}`).join(''),
    radio: decima(radio),
    letra: decima(letra),
    letreros: caben ? libres : normales,
  };
}

/** Qué parte del total es gasolina, de 0 a 100. */
export const parteGasolina = (gasolina: number, total: number) =>
  total > 0 ? Math.round((gasolina / total) * 100) : 100;
