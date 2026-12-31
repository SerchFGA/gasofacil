// La cifra viva de cada guía (T-019, RF-018): sale del dato del día, nunca del texto.
import type { Producto } from './banderas';
import { pesos } from './presentacion';

export type DatoGuia = 'premium' | 'litro' | 'llantas' | 'frontera';

/** Lo que sube el consumo con la presión de las llantas incorrecta. Catálogo de la Conuee, 2026. */
export const PCT_LLANTAS = 5;

export interface MunicipioPromedio {
  estado_slug: string;
  slug: string;
  nombre: string;
  centavos: number;
}

/** Ciudades de la frontera norte, por su clave del INEGI. */
export const FRONTERA = [
  '02002',
  '02004',
  '05025',
  '08037',
  '26043',
  '26055',
  '28022',
  '28027',
  '28032',
];

export function cifraDe(
  dato: DatoGuia,
  promedio: Partial<Record<Producto, number>>,
  litros: number,
  frontera: MunicipioPromedio[],
): { valor: string; texto: string } | null {
  const { regular, premium } = promedio;
  if (regular === undefined) return null;
  if (dato === 'litro')
    return {
      valor: pesos(regular),
      texto: 'cuesta en promedio cada litro de regular: eso pierdes por cada litro que te falte.',
    };
  if (dato === 'llantas')
    return {
      valor: pesos(Math.round((regular * litros * PCT_LLANTAS) / 100)),
      texto: `de más por cada ${litros} litros de regular: es el ${PCT_LLANTAS} % que gastas con las llantas mal infladas.`,
    };
  if (dato === 'premium') {
    if (premium === undefined || premium <= regular) return null;
    return {
      valor: pesos((premium - regular) * litros),
      texto: `más cuestan ${litros} litros de premium que de regular, al promedio de México.`,
    };
  }
  const barata = frontera.toSorted((a, b) => a.centavos - b.centavos)[0];
  if (!barata || barata.centavos >= regular) return null;
  return {
    valor: pesos(regular - barata.centavos),
    texto: `menos por litro cuesta la regular en ${barata.nombre} que el promedio de México.`,
  };
}
