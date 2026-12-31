// Dónde van los anuncios (T-012, RF-012, RN-06, RN-07).
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import parametros from '../../config/parametros.json';
import { espacioDe } from '../../src/components/anuncios/permitidos';
import { AVISO_ACTUALIZADO } from '../../src/lib/seo/textos';

const config = {
  ANUNCIOS_ACTIVOS: true,
  ANUNCIOS_ESPACIOS: { ficha: '1', municipio: '2', estado: '3', marca: '4' },
};
const FICHA = '/gasolineras/jalisco/guadalajara/av-vallarta-2000-pl-9013-exp-es-2016/';

describe('espacioDe', () => {
  it('uno por tipo de página', () => {
    expect(espacioDe(FICHA, true, config)).toBe('1');
    expect(espacioDe('/gasolineras/jalisco/guadalajara/', true, config)).toBe('2');
    expect(espacioDe('/gasolineras/jalisco/', true, config)).toBe('3');
    expect(espacioDe('/marcas/g500/', true, config)).toBe('4');
  });

  it.each([
    '/',
    '/cerca/',
    '/cerca/20_-104.json',
    '/favoritos/',
    '/privacidad/',
    '/fuentes/',
    '/calculadora/',
    '/facturacion/',
    '/facturacion/g500/',
    '/marcas/',
    '/api/alertas/',
    '/una-ruta-nueva/',
  ])('nunca en %s', (ruta) => {
    expect(espacioDe(ruta, true, config)).toBeNull();
  });

  it('apagados, sin id o en una página sin indexar, nada', () => {
    expect(espacioDe(FICHA, true, { ...config, ANUNCIOS_ACTIVOS: false })).toBeNull();
    expect(espacioDe(FICHA, false, config)).toBeNull();
    const sinId = { ...config, ANUNCIOS_ESPACIOS: { ...config.ANUNCIOS_ESPACIOS, ficha: '' } };
    expect(espacioDe(FICHA, true, sinId)).toBeNull();
  });
});

it('solo EspacioAnuncio.astro pide el script de Google, con la cuenta de ads.txt', () => {
  const con = readdirSync('src', { recursive: true, encoding: 'utf8' })
    .filter((f) => /\.(astro|ts)$/.test(f))
    .filter((f) => /googlesyndication|adsbygoogle/.test(readFileSync(`src/${f}`, 'utf8')))
    .map((f) => f.replaceAll('\\', '/'));
  expect(con).toEqual(['components/anuncios/EspacioAnuncio.astro']);
  const cuenta = readFileSync('public/ads.txt', 'utf8').match(/pub-\d+/)![0];
  expect(readFileSync(`src/${con[0]}`, 'utf8')).toContain(`'ca-${cuenta}'`);
});

// El aviso vigente dice que hoy no hay anuncios: encenderlos obliga a revisarlo y cambiar su fecha.
it('encendidos, el aviso de privacidad es de una fecha posterior', () => {
  const aviso = readFileSync('src/pages/privacidad/index.astro', 'utf8');
  if (!parametros.ANUNCIOS_ACTIVOS) return expect(aviso).toContain('Hoy el sitio no');
  expect(AVISO_ACTUALIZADO > '2026-12-31').toBe(true);
  // El script puede leer lo guardado en el teléfono: esta promesa ya no se podría sostener.
  expect(aviso).not.toContain('ni tus gasolineras guardadas');
});
