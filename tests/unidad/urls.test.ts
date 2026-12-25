// T-013 (RF-009): URL de la ficha `/gasolineras/{estado}/{municipio}/{slug}-{permiso}/`. El permiso
// resuelve la ficha; el slug es decorativo y, si no coincide, la página responde 301 a la canónica.
import { describe, expect, it } from 'vitest';
import {
  permisoDeSegmento,
  rutaFicha,
  segmentoPermiso,
  separarSegmentoFicha,
  slugFicha,
} from '../../src/lib/seo/urls';

describe('permiso en la URL', () => {
  it.each([
    ['PL/658/EXP/ES/2015', 'pl-658-exp-es-2015'],
    ['CNE/PL/138/EXP/ES/2025', 'cne-pl-138-exp-es-2025'],
    ['PL/22552/EXP/ES/MM/2019', 'pl-22552-exp-es-mm-2019'],
    ['PL/11525/EXP/ESA/2015', 'pl-11525-exp-esa-2015'],
    ['PL/20046/TRA/OM/2017', 'pl-20046-tra-om-2017'],
  ])('%s va y vuelve', (permiso, segmento) => {
    expect(segmentoPermiso(permiso)).toBe(segmento);
    expect(permisoDeSegmento(segmento)).toBe(permiso);
  });

  it('acepta el segmento en mayúsculas y quita espacios del permiso', () => {
    expect(permisoDeSegmento('PL-658-EXP-ES-2015')).toBe('PL/658/EXP/ES/2015');
    expect(segmentoPermiso(' PL/658/EXP/ES/2015 ')).toBe('pl-658-exp-es-2015');
  });
});

describe('slug de la ficha', () => {
  it('sale de la calle y el número, sin acentos ni «Gasolinera»', () => {
    expect(slugFicha('Gasolinera Av. Alejandro de la Cruz Saucedo 621', 'PL/1/EXP/ES/2015')).toBe(
      'av-alejandro-de-la-cruz-saucedo-621',
    );
    expect(slugFicha('Gasolinera Calz. Tláhuac Km 1.5', 'PL/1/EXP/ES/2015')).toBe(
      'calz-tlahuac-km-1-5',
    );
  });

  it('una calle con «/» se conserva', () => {
    expect(slugFicha('Gasolinera Carr. Mexicali / San Luis 4710', 'PL/1/EXP/ES/2015')).toBe(
      'carr-mexicali-san-luis-4710',
    );
  });

  it('sin calle queda «gasolinera» y no repite el permiso', () => {
    expect(slugFicha('Gasolinera PL/1568/EXP/ES/2015', 'PL/1568/EXP/ES/2015')).toBe('gasolinera');
    expect(slugFicha('Gasolinera CNE/PL/138/EXP/ES/2025', 'CNE/PL/138/EXP/ES/2025')).toBe(
      'gasolinera',
    );
  });
});

describe('segmento de la ficha', () => {
  it('separa slug y permiso aunque el slug tenga guiones o la palabra «pl»', () => {
    expect(separarSegmentoFicha('av-pl-reforma-12-pl-658-exp-es-2015')).toEqual({
      slug: 'av-pl-reforma-12',
      segmento: 'pl-658-exp-es-2015',
      permiso: 'PL/658/EXP/ES/2015',
    });
    expect(separarSegmentoFicha('gasolinera-cne-pl-138-exp-es-2025')).toEqual({
      slug: 'gasolinera',
      segmento: 'cne-pl-138-exp-es-2025',
      permiso: 'CNE/PL/138/EXP/ES/2025',
    });
    expect(separarSegmentoFicha('gasolinera-pl-11525-exp-esa-2015')).toEqual({
      slug: 'gasolinera',
      segmento: 'pl-11525-exp-esa-2015',
      permiso: 'PL/11525/EXP/ESA/2015',
    });
    expect(separarSegmentoFicha('pl-20046-tra-om-2017')?.permiso).toBe('PL/20046/TRA/OM/2017');
    expect(separarSegmentoFicha('blvd-norte-pl-22552-exp-es-mm-2019')).toEqual({
      slug: 'blvd-norte',
      segmento: 'pl-22552-exp-es-mm-2019',
      permiso: 'PL/22552/EXP/ES/MM/2019',
    });
  });

  it('acepta el permiso solo, sin slug', () => {
    expect(separarSegmentoFicha('pl-658-exp-es-2015')).toEqual({
      slug: '',
      segmento: 'pl-658-exp-es-2015',
      permiso: 'PL/658/EXP/ES/2015',
    });
  });

  it('devuelve null si no hay permiso reconocible', () => {
    expect(separarSegmentoFicha('av-reforma-12')).toBeNull();
    expect(separarSegmentoFicha('')).toBeNull();
    expect(separarSegmentoFicha('pl-abc-exp-es-2015')).toBeNull();
  });

  it('arma la ruta canónica', () => {
    expect(
      rutaFicha({
        estado: 'aguascalientes',
        municipio: 'jesus-maria',
        nombre: 'Gasolinera Av. Alejandro de la Cruz Saucedo 621',
        permiso: 'PL/5588/EXP/ES/2015',
      }),
    ).toBe(
      '/gasolineras/aguascalientes/jesus-maria/av-alejandro-de-la-cruz-saucedo-621-pl-5588-exp-es-2015/',
    );
  });

  it('un slug que termina en «cne» no se confunde con un permiso CNE/PL (ida y vuelta)', () => {
    for (const [nombre, permiso] of [
      ['Gasolinera Calle Cne', 'PL/1/EXP/ES/2015'],
      ['Gasolinera Av. Juárez Cne', 'CNE/PL/2/EXP/ES/2015'],
      ['Gasolinera Cne', 'PL/3/EXP/ESA/2015'],
    ]) {
      const ruta = rutaFicha({ estado: 'e', municipio: 'm', nombre, permiso });
      const segmento = ruta.split('/').at(-2)!;
      expect(separarSegmentoFicha(segmento)!.permiso).toBe(permiso);
    }
  });
});
