import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { aCentavos } from '../../scripts/ingesta/centavos.ts';
import { parsearPrecios, parsearUbicaciones } from '../../scripts/ingesta/parsear.ts';
import { fusionarPrecios } from '../../scripts/ingesta/fusionar.ts';
import { banderasDeEstacion } from '../../scripts/ingesta/validar.ts';
import { revisarCompuertas } from '../../scripts/ingesta/compuertas.ts';
import { leerParametros, umbralesDe } from '../../scripts/ingesta/parametros.ts';

const fixture = (n: string) => readFileSync(`tests/fixtures/${n}`, 'utf8');
const PRECIOS = fixture('prices.xml');
const UBICACIONES = fixture('places.xml');
const umbrales = umbralesDe(leerParametros(readFileSync('config/parametros.json', 'utf8')));

describe('aCentavos', () => {
  it('convierte el texto de la CNE sin pasar por flotantes', () => {
    expect(aCentavos('27')).toBe(2700);
    expect(aCentavos('27.9')).toBe(2790);
    expect(aCentavos('22.95')).toBe(2295);
    expect(aCentavos('0.01')).toBe(1);
    expect(aCentavos(' 23.58 ')).toBe(2358);
  });
  it('rechaza lo que no es un precio', () => {
    for (const malo of ['', 'abc', '-1', '23.456', '23,5', '1e3'])
      expect(aCentavos(malo)).toBeNull();
  });
});

describe('parametros', () => {
  it('lee los umbrales de config/parametros.json', () => {
    expect(umbrales.precioMinCentavos).toBe(1000);
    expect(umbrales.precioMaxCentavos).toBe(4000);
    expect(umbrales.topeRegularCentavos).toBe(2400);
    expect(umbrales.topeDieselCentavos).toBe(2700);
    expect(umbrales.saltoBruscoPct).toBe(15);
    expect(umbrales.variacionConteoPct).toBe(10);
    expect(umbrales.cuarentenaPct).toBe(5);
  });
});

describe('parsear', () => {
  it('lee los bloques de precios aunque el archivo traiga BOM', () => {
    const bloques = parsearPrecios(PRECIOS);
    expect(bloques).toHaveLength(21);
    expect(bloques[0]).toEqual({ placeId: 1001, producto: 'regular', texto: '22.95' });
  });
  it('lee las ubicaciones y deja null las coordenadas vacías', () => {
    const u = parsearUbicaciones(UBICACIONES);
    expect(u).toHaveLength(9);
    expect(u[0]).toEqual({
      placeId: 1001,
      razonSocial: 'COMBUSTIBLES DEL VALLE DE PRUEBA, S.A. DE C.V.',
      permiso: 'PL/1001/EXP/ES/2015',
      lon: -99.1332,
      lat: 19.4326,
    });
    expect(u.find((x) => x.placeId === 1007)).toMatchObject({ lon: null, lat: null });
  });
});

describe('fusionarPrecios', () => {
  const { precios, cuarentena } = fusionarPrecios(parsearPrecios(PRECIOS));
  it('junta los bloques complementarios de una estación', () => {
    expect(precios.get(1002)).toEqual({ regular: 2369, premium: 2779, diesel: 2700 });
  });
  it('toma una vez un valor repetido igual', () => {
    expect(precios.get(1003)).toEqual({ regular: 2350, premium: 2810 });
  });
  it('manda a cuarentena el producto con valores en conflicto y conserva los demás', () => {
    expect(precios.get(1004)).toEqual({ regular: 2399, premium: 2964 });
    expect(cuarentena).toEqual([
      {
        placeId: 1004,
        producto: 'diesel',
        motivo: 'CONFLICTO_DUPLICADO',
        valores: ['27', '21.02'],
      },
    ]);
  });
  it('manda a cuarentena un precio inválido, como 0, sin tumbar la ingesta', () => {
    const r = fusionarPrecios([
      { placeId: 7, producto: 'regular', texto: '0' },
      { placeId: 7, producto: 'premium', texto: '28.10' },
    ]);
    expect(r.precios.get(7)).toEqual({ premium: 2810 });
    expect(r.cuarentena).toEqual([
      { placeId: 7, producto: 'regular', motivo: 'PRECIO_INVALIDO', valores: ['0'] },
    ]);
  });
  it('cuenta 9 estaciones con precio', () => {
    expect(precios.size).toBe(9);
  });
});

describe('banderasDeEstacion', () => {
  const { precios } = fusionarPrecios(parsearPrecios(PRECIOS));
  const ubic = new Map(parsearUbicaciones(UBICACIONES).map((u) => [u.placeId, u]));
  const banderas = (id: number, anteriores = {}) =>
    banderasDeEstacion(
      { precios: precios.get(id)!, ubicacion: ubic.get(id), anteriores },
      umbrales,
    );

  it('una estación normal no tiene banderas', () => {
    expect(banderas(1001)).toEqual({ estacion: [], producto: {} });
  });
  it('marca Premium más barata que Regular y Regular sobre el tope', () => {
    const b = banderas(1005);
    expect(b.estacion).toContain('PREMIUM_MENOR_REGULAR');
    expect(b.producto.regular).toContain('SOBRE_TOPE');
  });
  it('marca un precio fuera de rango', () => {
    expect(banderas(1006).producto.diesel).toContain('FUERA_DE_RANGO');
  });
  it('marca coordenadas vacías, fuera de México o sin ubicación', () => {
    expect(banderas(1007).estacion).toContain('SIN_COORDENADAS');
    expect(banderas(1008).estacion).toContain('FUERA_DE_MEXICO');
    expect(banderas(1010).estacion).toContain('SIN_UBICACION');
  });
  it('marca un salto brusco contra el precio anterior', () => {
    expect(banderas(1001, { regular: 1900 }).producto.regular).toContain('SALTO_BRUSCO');
    expect(banderas(1001, { regular: 2290 }).producto.regular ?? []).not.toContain('SALTO_BRUSCO');
  });
});

describe('revisarCompuertas', () => {
  it('pasa la primera ingesta, sin ingesta anterior', () => {
    expect(
      revisarCompuertas(
        { estaciones: 100, anteriores: null, precios: 300, enCuarentena: 1 },
        umbrales,
      ).ok,
    ).toBe(true);
  });
  it('aborta si el conteo de estaciones varía más del umbral', () => {
    const r = revisarCompuertas(
      { estaciones: 85, anteriores: 100, precios: 255, enCuarentena: 0 },
      umbrales,
    );
    expect(r.ok).toBe(false);
    expect(r.motivos[0]).toMatch(/estaciones/);
  });
  it('aborta si la cuarentena pasa del umbral', () => {
    const r = revisarCompuertas(
      { estaciones: 100, anteriores: 100, precios: 100, enCuarentena: 6 },
      umbrales,
    );
    expect(r.ok).toBe(false);
    expect(r.motivos[0]).toMatch(/cuarentena/);
  });
});

describe('parámetros con más de dos decimales', () => {
  it('se rechazan en lugar de redondearse en silencio', () => {
    expect(() =>
      umbralesDe({
        ...leerParametros(readFileSync('config/parametros.json', 'utf8')),
        PRECIO_MAX_VALIDO: 40.005,
      }),
    ).toThrow();
  });
});
