// Temas de las ilustraciones de noticias y guías (T-023). Cada nota elige uno en su archivo y de ahí
// salen su dibujo (`Escena.astro`) y la palabra que dice de qué trata.
export const TEMAS = [
  'impuesto',
  'casetas',
  'tope',
  'multas',
  'pago',
  'semana',
  'octanaje',
  'litros',
  'rendimiento',
  'frontera',
  'vales',
  'viaje',
  'rutas',
  'factura',
  'ano',
  'carretera',
] as const;
export type Tema = (typeof TEMAS)[number];

export const ETIQUETAS: Record<Tema, string> = {
  impuesto: 'Impuesto',
  casetas: 'Casetas',
  tope: 'Tope de precio',
  multas: 'Profeco',
  pago: 'Forma de pago',
  semana: 'Precios',
  octanaje: 'Octanaje',
  litros: 'Litros completos',
  rendimiento: 'Ahorro',
  frontera: 'Frontera',
  vales: 'Vales',
  viaje: 'Calculadora',
  rutas: 'Casetas',
  factura: 'Factura',
  ano: 'Precios',
  carretera: 'Aviso',
};
