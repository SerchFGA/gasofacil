// T-008: slugs de las URLs de estados y municipios (`/gasolineras/{estado}/{municipio}/`).
import { describe, expect, it } from 'vitest';
import { aSlug, slugsEstados, slugsMunicipios } from '../../scripts/geografia/slugs.ts';

describe('aSlug', () => {
  it('quita acentos, baja a minúsculas y une con guiones', () => {
    expect(aSlug('Álvaro Obregón')).toBe('alvaro-obregon');
    expect(aSlug('San Luis Potosí')).toBe('san-luis-potosi');
    expect(aSlug('  Heroica Ciudad de Juchitán de Zaragoza ')).toBe(
      'heroica-ciudad-de-juchitan-de-zaragoza',
    );
    expect(aSlug('Ñuu Savi (Mixteca)')).toBe('nuu-savi-mixteca');
    expect(aSlug("Dzidzantún, Yuc. 'Centro'")).toBe('dzidzantun-yuc-centro');
  });
});

describe('slugsEstados', () => {
  it('usa el nombre corto que se busca para los estados con nombre oficial largo', () => {
    const s = slugsEstados([
      { cveEnt: '05', nombre: 'Coahuila de Zaragoza' },
      { cveEnt: '09', nombre: 'Ciudad de México' },
      { cveEnt: '15', nombre: 'México' },
      { cveEnt: '16', nombre: 'Michoacán de Ocampo' },
      { cveEnt: '30', nombre: 'Veracruz de Ignacio de la Llave' },
      { cveEnt: '24', nombre: 'San Luis Potosí' },
    ]);
    expect(s).toEqual(
      new Map([
        ['05', 'coahuila'],
        ['09', 'ciudad-de-mexico'],
        ['15', 'estado-de-mexico'],
        ['16', 'michoacan'],
        ['30', 'veracruz'],
        ['24', 'san-luis-potosi'],
      ]),
    );
  });
  it('falla si dos estados quedan con el mismo slug', () => {
    expect(() =>
      slugsEstados([
        { cveEnt: '01', nombre: 'Uno' },
        { cveEnt: '02', nombre: 'uno' },
      ]),
    ).toThrow(/uno/);
  });
});

describe('slugsMunicipios', () => {
  it('repite slug entre estados, pero lo desempata con la clave dentro de un estado', () => {
    const s = slugsMunicipios([
      { cvegeo: '20318', nombre: 'San Pedro Mixtepec' },
      { cvegeo: '20319', nombre: 'San Pedro Mixtepec' },
      { cvegeo: '20001', nombre: 'Abejones' },
      { cvegeo: '14039', nombre: 'Guadalajara' },
      { cvegeo: '32017', nombre: 'Guadalupe' },
      { cvegeo: '19026', nombre: 'Guadalupe' },
    ]);
    expect(s.get('20318')).toBe('san-pedro-mixtepec-318');
    expect(s.get('20319')).toBe('san-pedro-mixtepec-319');
    expect(s.get('20001')).toBe('abejones');
    expect(s.get('32017')).toBe('guadalupe');
    expect(s.get('19026')).toBe('guadalupe');
  });
  it('el desempate no depende del orden de entrada', () => {
    const a = slugsMunicipios([
      { cvegeo: '20319', nombre: 'San Pedro Mixtepec' },
      { cvegeo: '20318', nombre: 'San Pedro Mixtepec' },
    ]);
    expect(a.get('20318')).toBe('san-pedro-mixtepec-318');
  });
});

// Un slug publicado no cambia solo (I6): lo guardado en D1 manda sobre lo que diría el nombre.
describe('slugs ya guardados', () => {
  it('un estado guardado conserva su slug aunque su nombre cambie; uno nuevo no puede repetirlo', () => {
    const s = slugsEstados(
      [
        { cveEnt: '09', nombre: 'Ciudad de México (nuevo nombre)' },
        { cveEnt: '20', nombre: 'Oaxaca' },
      ],
      new Map([['09', 'ciudad-de-mexico']]),
    );
    expect(s).toEqual(
      new Map([
        ['09', 'ciudad-de-mexico'],
        ['20', 'oaxaca'],
      ]),
    );
    expect(() =>
      slugsEstados(
        [{ cveEnt: '33', nombre: 'Ciudad de México' }],
        new Map([['09', 'ciudad-de-mexico']]),
      ),
    ).toThrow(/ciudad-de-mexico/);
  });

  it('un municipio guardado conserva su slug y el homónimo nuevo lleva su clave', () => {
    const guardados = new Map([
      ['19039', { nombre: 'Monterrey', slug: 'monterrey' }],
      ['20318', { nombre: 'San Pedro Mixtepec', slug: 'san-pedro-mixtepec-318' }],
      ['20319', { nombre: 'San Pedro Mixtepec', slug: 'san-pedro-mixtepec-319' }],
      ['09015', { nombre: 'Cuauhtémoc', slug: 'cuauhtemoc' }],
    ]);
    const s = slugsMunicipios(
      [
        { cvegeo: '19039', nombre: 'Monterrey' },
        { cvegeo: '19999', nombre: 'Monterrey' },
        { cvegeo: '20318', nombre: 'San Pedro Mixtepec' },
        { cvegeo: '20319', nombre: 'San Pedro Mixtepec' },
        { cvegeo: '20500', nombre: 'San Pedro Mixtepec' },
        { cvegeo: '09015', nombre: 'Cuauhtémoc Centro' },
        { cvegeo: '09018', nombre: 'Nuevo' },
      ],
      guardados,
    );
    expect(s.get('19039')).toBe('monterrey');
    expect(s.get('19999')).toBe('monterrey-999');
    expect(s.get('20318')).toBe('san-pedro-mixtepec-318');
    expect(s.get('20500')).toBe('san-pedro-mixtepec-500');
    expect(s.get('09015')).toBe('cuauhtemoc');
    expect(s.get('09018')).toBe('nuevo');
  });

  it('un nuevo cuyo nombre da el slug de uno guardado que ya no viene en la capa lleva su clave', () => {
    const s = slugsMunicipios(
      [{ cvegeo: '09020', nombre: 'Cuauhtémoc' }],
      new Map([['09015', { nombre: 'Cuauhtémoc', slug: 'cuauhtemoc' }]]),
    );
    expect(s.get('09020')).toBe('cuauhtemoc-020');
  });

  it('sin nada guardado da lo mismo que antes', () => {
    const entrada = [
      { cvegeo: '20318', nombre: 'San Pedro Mixtepec' },
      { cvegeo: '20319', nombre: 'San Pedro Mixtepec' },
      { cvegeo: '20001', nombre: 'Abejones' },
    ];
    expect(slugsMunicipios(entrada, new Map())).toEqual(slugsMunicipios(entrada));
  });
});

describe('nombres que no dan slug', () => {
  it('un nombre sin letras ni números falla en lugar de guardar un slug vacío', () => {
    expect(() => slugsEstados([{ cveEnt: '01', nombre: '¿?' }])).toThrow(/slug/);
    expect(() => slugsMunicipios([{ cvegeo: '01001', nombre: '---' }])).toThrow(/slug/);
  });
});
