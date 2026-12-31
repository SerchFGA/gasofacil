// RF-013: qué marca tiene una estación, con dos fuentes y sin inventar. Puntos y nombres inventados.
import { describe, expect, it } from 'vitest';
import { identificar, marcaDelNombre } from '../../scripts/marcas/identificar';

const M = 1 / 111_195; // un metro, en grados de latitud
const p = (metros: number) => ({ lat: 20 + metros * M, lon: -100 });
const estacion = (id: string, metros: number) => ({ id, ...p(metros) });
const sitio = (marca: string, metros: number) => ({ marca, ...p(metros) });

describe('marcaDelNombre', () => {
  it.each([
    ['GASOLINERA G500', 'g500'],
    ['G 500 INTERLOMAS', 'g500'],
    ['OXXO GAS SUC CENTRO 123', 'oxxo-gas'],
    ['PETRO 7 SUC 1', 'petro-seven'],
    ['Gasolinería Petro Seven', 'petro-seven'],
    ['EL TULIPAN GASOLINERA SHELL', 'shell'],
    ['ESTACIÓN DE SERVICIO VALERO', 'valero'],
    ['RENDI CHICAS', 'rendichicas'],
  ])('%s es %s', (nombre, marca) => expect(marcaDelNombre(nombre)).toBe(marca));

  it.each([
    'LUPITA VALERO', // un apellido
    'SERVICIO DEL ARCO',
    'GASOLINERA PEMEX',
    'OXXO CENTRO',
    'GASOLINERA GULFSTREAM',
    'MOBIL SHELL',
    'GASOLINERA BP Y GULF',
    '',
  ])('%s no tiene marca', (nombre) => expect(marcaDelNombre(nombre)).toBeNull());
});

describe('identificar', () => {
  const una = (sitios: ReturnType<typeof sitio>[], denue: ReturnType<typeof sitio>[] = []) =>
    identificar([estacion('a', 0)], sitios, denue, 50);

  it('la más cercana, si está a la tolerancia o menos', () => {
    expect(una([sitio('bp', 40)])).toEqual({ a: 'bp' });
    expect(una([sitio('bp', 60)])).toEqual({});
  });
  it('no le toma la marca a la de enfrente', () => {
    const dos = [estacion('a', 0), estacion('b', 45)];
    expect(identificar(dos, [sitio('bp', 40)], [], 50)).toEqual({ b: 'bp' });
  });
  it('manda el sitio de la marca; el DENUE entra donde no hay', () => {
    expect(una([sitio('bp', 10)], [sitio('gulf', 5)])).toEqual({ a: 'bp' });
    expect(una([], [sitio('gulf', 5)])).toEqual({ a: 'gulf' });
  });
  it('dos marcas de sitio a la misma distancia no se adivinan', () => {
    expect(una([sitio('bp', 10), sitio('shell', 10)])).toEqual({});
  });
  it('la unidad del DENUE sin marca conocida también cuenta como vecina', () => {
    const denue = [{ marca: null, ...p(5) }, sitio('gulf', 30)];
    expect(identificar([estacion('a', 0)], [], denue, 50)).toEqual({});
  });
});
