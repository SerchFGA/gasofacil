// T-008 PR B (RF-004, RN-03, RN-05): el nombre público de una estación sale de su dirección del
// DENUE o de su permiso, nunca de la razón social. Las calles de estas pruebas son inventadas.
import { describe, expect, it } from 'vitest';
import { esIndexable, hayPromedio } from '../../src/lib/datos/indexacion.ts';
import {
  asentamiento,
  nombreMostrado,
  nombrePropio,
  viaLegible,
} from '../../src/lib/datos/nombre.ts';

describe('nombrePropio', () => {
  it('pasa las mayúsculas del DENUE a nombre propio, con partículas en minúscula', () => {
    expect(nombrePropio('BENITO JUÁREZ')).toBe('Benito Juárez');
    expect(nombrePropio('PASEO DE LA REFORMA')).toBe('Paseo de la Reforma');
    expect(nombrePropio('DE LOS INSURGENTES')).toBe('De los Insurgentes');
    expect(nombrePropio('MÉXICO-PUEBLA KM 12')).toBe('México-Puebla Km 12');
    expect(nombrePropio('ÑANDÚ')).toBe('Ñandú');
  });

  it('conserva los números romanos y las claves con números', () => {
    expect(nombrePropio('FERNANDO VII')).toBe('Fernando VII');
    expect(nombrePropio('EJE 3 SUR')).toBe('Eje 3 Sur');
    expect(nombrePropio('5 DE MAYO')).toBe('5 de Mayo');
    expect(nombrePropio('KM 5 S/N')).toBe('Km 5 S/N');
  });
});

describe('viaLegible', () => {
  it('abrevia el tipo de vialidad y no lo repite si la calle ya lo trae', () => {
    expect(viaLegible('AVENIDA', 'BENITO JUÁREZ')).toBe('Av. Benito Juárez');
    expect(viaLegible('BOULEVARD', 'ADOLFO LÓPEZ MATEOS')).toBe('Blvd. Adolfo López Mateos');
    expect(viaLegible('CARRETERA', 'CARRETERA FEDERAL 57')).toBe('Carretera Federal 57');
    expect(viaLegible('CALLE', '5 DE MAYO')).toBe('Calle 5 de Mayo');
    expect(viaLegible(null, 'INDEPENDENCIA')).toBe('Independencia');
    expect(viaLegible('AVENIDA', null)).toBeNull();
    // Revisión del 2026-12-17: la calle ya trae el tipo abreviado («Av. Av. Juárez» no).
    expect(viaLegible('AVENIDA', 'AV. JUÁREZ')).toBe('Av. Juárez');
    expect(viaLegible('AVENIDA', 'AV JUÁREZ')).toBe('Av Juárez');
    expect(viaLegible('BOULEVARD', 'BLVD. KUKULCÁN')).toBe('Blvd. Kukulcán');
    expect(viaLegible('CALZADA', 'CALZ. DEL HUESO')).toBe('Calz. del Hueso');
    expect(viaLegible('PROLONGACIÓN', 'PROL. REFORMA')).toBe('Prol. Reforma');
    expect(viaLegible('PERIFÉRICO', 'PERIF. SUR')).toBe('Perif. Sur');
    expect(viaLegible('AVENIDA', 'AVE MARÍA')).toBe('Av. Ave María');
    expect(viaLegible('CALLEJÓN', 'DEL BESO')).toBe('Callejón del Beso');
  });
});

describe('asentamiento', () => {
  it('abrevia la colonia y nombra los demás por su tipo, sin repetirlo', () => {
    expect(asentamiento('COLONIA', 'CENTRO')).toBe('Col. Centro');
    expect(asentamiento('FRACCIONAMIENTO', 'LOS ARCOS')).toBe('Fraccionamiento los Arcos');
    expect(asentamiento('EJIDO', 'EJIDO LA PAZ')).toBe('Ejido la Paz');
    expect(asentamiento('AMPLIACION', 'DEL VALLE')).toBe('Ampliación del Valle');
    // Sin un tipo que diga algo, solo el nombre.
    expect(asentamiento(null, 'CENTRO')).toBe('Centro');
    expect(asentamiento('OTRO', 'CENTRO')).toBe('Centro');
    expect(asentamiento('COLONIA', null)).toBeNull();
  });
});

describe('nombreMostrado', () => {
  it('con calle: «Gasolinera» más la vía y el número', () => {
    expect(
      nombreMostrado({
        tipoVial: 'AVENIDA',
        calle: 'BENITO JUÁREZ',
        numero: '123',
        permiso: 'PL/658/EXP/ES/2015',
      }),
    ).toBe('Gasolinera Av. Benito Juárez 123');
    expect(
      nombreMostrado({
        tipoVial: 'CALLE',
        calle: 'MORELOS',
        numero: null,
        permiso: 'PL/1/EXP/ES/2015',
      }),
    ).toBe('Gasolinera Calle Morelos');
  });

  it('sin calle: «Gasolinera» más el permiso (decisión de Sergio, 2026-12-16)', () => {
    expect(
      nombreMostrado({ tipoVial: null, calle: null, numero: null, permiso: 'PL/658/EXP/ES/2015' }),
    ).toBe('Gasolinera PL/658/EXP/ES/2015');
    expect(
      nombreMostrado({
        tipoVial: 'AVENIDA',
        calle: '  ',
        numero: '9',
        permiso: 'CNE/PL/7/EXP/ES/2025',
      }),
    ).toBe('Gasolinera CNE/PL/7/EXP/ES/2025');
  });
});

it('un estado sin ningún precio que cuente no se indexa, como en el sitemap (RF-009)', () => {
  expect(hayPromedio({})).toBe(false);
  expect(hayPromedio({ regular: 0 })).toBe(false);
  expect(hayPromedio({ diesel: 1 })).toBe(true);
});

describe('esIndexable (RN-05, redefinida el 2026-12-17)', () => {
  it('pide precio vigente, municipio y dirección con calle', () => {
    const base = { precioVigente: true, cveMun: '015', calle: 'BENITO JUÁREZ' };
    expect(esIndexable(base)).toBe(true);
    expect(esIndexable({ ...base, precioVigente: false })).toBe(false);
    expect(esIndexable({ ...base, cveMun: null })).toBe(false);
    expect(esIndexable({ ...base, calle: null })).toBe(false);
    expect(esIndexable({ ...base, calle: ' ' })).toBe(false);
  });
});
