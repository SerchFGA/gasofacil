// Lo que entiende el buscador. Los casos salen de probarlo en producción el 2026-12-31.
import { describe, expect, it } from 'vitest';
import {
  buscar,
  buscarCodigo,
  codigoBuscado,
  codigoEn,
  diferencias,
  opcionesDe,
  type Codigos,
  type Lugares,
} from '../../src/lib/buscar';

const LUGARES: Lugares = {
  estados: [
    ['02', 'Baja California', 'baja-california'],
    ['09', 'Ciudad de México', 'ciudad-de-mexico'],
    ['14', 'Jalisco', 'jalisco'],
    ['15', 'México', 'mexico'],
    ['21', 'Puebla', 'puebla'],
    ['23', 'Quintana Roo', 'quintana-roo'],
    ['08', 'Chihuahua', 'chihuahua'],
  ],
  municipios: [
    ['02', 'Tijuana', 'tijuana', 240],
    ['08', 'Juárez', 'juarez', 190],
    ['14', 'Zapopan', 'zapopan', 150],
    ['14', 'Guadalajara', 'guadalajara', 170],
    ['21', 'Puebla', 'puebla', 200],
    ['21', 'San Andrés Cholula', 'san-andres-cholula', 30],
    ['23', 'Benito Juárez', 'benito-juarez', 107],
    ['09', 'Benito Juárez', 'benito-juarez', 40],
  ],
  paginas: [
    ['G500', 'Precios por marca', '/marcas/g500/', 'G500'],
    ['Oxxo Gas', 'Precios por marca', '/marcas/oxxo-gas/', 'Oxxo Gas'],
    ['Facturar en G500', 'Portal y pasos', '/facturacion/g500/', 'G500 facturar factura'],
    ['Cerca de mí', 'Mapa y lista', '/cerca/', 'cerca de mi cercanas'],
  ],
};
const opciones = opcionesDe(LUGARES);
const rutas = (q: string) => buscar(opciones, q, 7).map((o) => o.ruta);

describe('buscar', () => {
  it.each([
    ['tij', '/gasolineras/baja-california/tijuana/'],
    ['zapopan jalisco', '/gasolineras/jalisco/zapopan/'],
    ['jalisco zapopan', '/gasolineras/jalisco/zapopan/'],
    ['Zapopan, Jal', '/gasolineras/jalisco/zapopan/'],
    ['tijuna', '/gasolineras/baja-california/tijuana/'],
    ['guadaljara', '/gasolineras/jalisco/guadalajara/'],
    ['gasolineras en zapopan', '/gasolineras/jalisco/zapopan/'],
    ['cancun', '/gasolineras/quintana-roo/benito-juarez/'],
    ['benito juarez cdmx', '/gasolineras/ciudad-de-mexico/benito-juarez/'],
    ['cd juarez', '/gasolineras/chihuahua/juarez/'],
    ['cdmx', '/gasolineras/ciudad-de-mexico/'],
    ['ciudad de méxico', '/gasolineras/ciudad-de-mexico/'],
    ['estado de mexico', '/gasolineras/mexico/'],
    ['g500', '/marcas/g500/'],
    ['g 500', '/marcas/g500/'],
    ['oxxogas', '/marcas/oxxo-gas/'],
    ['tijuana bc', '/gasolineras/baja-california/tijuana/'],
    ['facturar g500', '/facturacion/g500/'],
    ['gasolineras cerca de mi', '/cerca/'],
    ['cholula', '/gasolineras/puebla/san-andres-cholula/'],
  ])('«%s» lleva primero a %s', (q, ruta) => {
    expect(rutas(q)[0]).toBe(ruta);
  });

  it('un estado solo no llena la lista con sus municipios', () => {
    expect(rutas('jalisco')).toEqual(['/gasolineras/jalisco/']);
  });

  it('lo que coincide exacto no trae parecidos, y lo que no se parece no trae nada', () => {
    expect(rutas('tijuana')).toHaveLength(1);
    for (const q of ['qqqq', 'zzzzzzzz', '', '  ', 'gasolina', '-', 'zapopan puebla'])
      expect(rutas(q), q).toEqual([]);
  });

  it('una ciudad con otro nombre dice su municipio, y no se repite la misma página', () => {
    expect(buscar(opciones, 'cancún', 7)[0]).toMatchObject({
      nombre: 'Cancún',
      donde: 'Benito Juárez, Quintana Roo',
    });
    const r = rutas('benito');
    expect(new Set(r).size).toBe(r.length);
  });

  it('con la versión anterior del archivo, sin páginas, siguen los lugares', () => {
    const { estados, municipios } = LUGARES;
    const viejas = opcionesDe({ estados, municipios } as Lugares);
    expect(buscar(viejas, 'tijuana', 7)).toHaveLength(1);
  });

  it('respeta el máximo', () => {
    expect(buscar(opciones, 'p', 1)).toHaveLength(1);
  });
});

it('diferencias cuenta letras de más, de menos, cambiadas y volteadas', () => {
  expect(diferencias('tijuna', 'tijuana')).toBe(1);
  expect(diferencias('tijauna', 'tijuana')).toBe(1);
  expect(diferencias('puebla', 'puebla')).toBe(0);
  expect(diferencias('', 'abc')).toBe(3);
});

describe('código postal', () => {
  const codigos: Codigos = [
    ['21', 'puebla', '72000 72501 72502'],
    ['21', 'san-andres-cholula', '72810 72820'],
    ['14', 'zapopan', '45100'],
  ];
  const cp = (q: string) => buscarCodigo(opciones, LUGARES.estados, codigos, q, 7);

  it('reconoce un código, completo o a medias, y nada más', () => {
    expect(codigoEn('72501')).toBe('72501');
    expect(codigoEn(' C.P. 72501 ')).toBe('72501');
    expect(codigoEn('cp 725')).toBe('725');
    for (const q of ['g500', '72', '725011', 'puebla 72501', '']) expect(codigoEn(q), q).toBeNull();
  });
  it('cinco cifras son siempre código; menos, solo si no son un nombre', () => {
    const con = opcionesDe({
      ...LUGARES,
      paginas: [...LUGARES.paginas, ['Precio en 2027', 'Impuesto', '/p/', '2027 impuesto']],
    });
    for (const q of ['20270', '20271', '22027', '72501', '725'])
      expect(codigoBuscado(con, q), q).toBe(q);
    for (const q of ['2027', '500', 'g500', 'tijuana']) expect(codigoBuscado(con, q), q).toBeNull();
  });
  it('el código conocido da su municipio y lo dice', () => {
    expect(cp('72501')).toHaveLength(1);
    expect(cp('72501')[0]).toMatchObject({ nombre: 'Puebla', donde: 'Puebla, C.P. 72501' });
  });
  it('uno que no se conoce da los de las mismas tres cifras, sin afirmar que es el suyo', () => {
    expect(cp('72599')[0]).toMatchObject({ nombre: 'Puebla', donde: 'Puebla, C.P. 725…' });
    expect(cp('99999')).toEqual([]);
  });
});
