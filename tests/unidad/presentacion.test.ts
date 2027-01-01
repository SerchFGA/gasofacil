// T-013 bloque 2: formato de precios y fechas, semáforo y textos de SEO (RF-004, RF-005, RF-009).
import { describe, expect, it } from 'vitest';
import {
  ahorro,
  deCuantas,
  distancia,
  edicionDenue,
  fechaCorta,
  fechaLarga,
  pesos,
  plano,
  rotulo,
  semaforo,
} from '../../src/lib/presentacion';
import {
  descripcionEstado,
  descripcionFicha,
  descripcionMunicipio,
  tituloEstado,
  tituloFicha,
  tituloMunicipio,
} from '../../src/lib/seo/textos';

describe('formato', () => {
  it('pesos con dos decimales y signo, desde centavos enteros', () => {
    expect(pesos(2345)).toBe('$23.45');
    expect(pesos(2300)).toBe('$23.00');
    expect(pesos(5)).toBe('$0.05');
    expect(pesos(123456)).toBe('$1,234.56');
  });

  it('fecha del dato en español de México, sin corrimiento por zona horaria', () => {
    expect(fechaLarga('2026-12-24')).toBe('24 de diciembre de 2026');
    expect(fechaLarga('2026-01-01')).toBe('1 de enero de 2026');
  });

  it('edición del DENUE legible', () => {
    expect(edicionDenue('denue-2026-05-v4')).toBe('mayo de 2026');
    expect(edicionDenue(null)).toBeNull();
  });

  it('de cuántas gasolineras sale un promedio, por combustible', () => {
    expect(deCuantas(12345, 'regular')).toBe('de 12,345 gasolineras con regular');
    expect(deCuantas(1, 'diesel')).toBe('de 1 gasolinera con diésel');
  });

  it('ahorro en un tanque: diferencia por litros, nunca negativo', () => {
    expect(ahorro(2400, 2300, 40)).toBe(4000);
    expect(ahorro(2300, 2400, 40)).toBe(0);
  });
});

describe('semáforo contra el promedio', () => {
  it('barato, normal o caro según el porcentaje', () => {
    expect(semaforo(2352, 2400, 2)).toBe('barato'); // 2% abajo
    expect(semaforo(2353, 2400, 2)).toBe('normal');
    expect(semaforo(2448, 2400, 2)).toBe('caro'); // 2% arriba
    expect(semaforo(2447, 2400, 2)).toBe('normal');
  });

  it('sin promedio no hay semáforo', () => {
    expect(semaforo(2400, null, 2)).toBeNull();
    expect(semaforo(2400, 0, 2)).toBeNull();
  });
});

describe('títulos y descripciones', () => {
  it('ficha: nombre y municipio, sin pasar de 70 caracteres', () => {
    const t = tituloFicha('Gasolinera Av. Benito Juárez 120', 'Tijuana');
    // La plantilla larga pasa de 70: se usa la corta, que conserva «precio».
    expect(t).toBe('Gasolinera Av. Benito Juárez 120, Tijuana: precio hoy | gasofacil');
    expect(tituloFicha('Gasolinera Av. Juárez', 'Tecate')).toBe(
      'Gasolinera Av. Juárez en Tecate: precio de gasolina hoy | gasofacil',
    );
    const largo = tituloFicha(
      'Gasolinera Carretera Federal México-Puebla Kilómetro 120 Interior 4',
      'San Pedro Tlaquepaque',
    );
    expect(largo.length).toBeLessThanOrEqual(70);
    expect(largo.endsWith('| gasofacil')).toBe(true);
  });

  it('ficha: antes que perder el municipio, se quita la marca y luego «precio hoy»', () => {
    // Fichas reales que Google rastreó sin indexar (2026-12-29): salían sin municipio.
    expect(tituloFicha('Gasolinera Blvd. Paseo de la Juventud 200', 'Cortazar')).toBe(
      'Gasolinera Blvd. Paseo de la Juventud 200, Cortazar: precio hoy',
    );
    // Con «: precio hoy» serían 71 caracteres.
    expect(tituloFicha('Gasolinera Carretera Mexico Huixquilucan 1083', 'Huixquilucan')).toBe(
      'Gasolinera Carretera Mexico Huixquilucan 1083, Huixquilucan',
    );
  });

  it('ficha: si calle y municipio no caben, se recorta la calle y no el municipio', () => {
    const calle = 'Gasolinera Carretera Federal México-Puebla Kilómetro 120 Interior 4';
    const t = tituloFicha(calle, 'San Pedro Tlaquepaque');
    expect(t).toMatch(/^Gasolinera Carretera Federal .*…, San Pedro Tlaquepaque \| gasofacil$/);
    expect(t.length).toBeLessThanOrEqual(70);
    // Los municipios de nombre más largo: se conserva la calle y el recorte lo comparten.
    for (const m of [
      'Dolores Hidalgo Cuna de la Independencia Nacional',
      'Heroica Villa Tezoatlán de Segura y Luna, Cuna de la Independencia de Oaxaca',
    ]) {
      const corto = tituloFicha('Gasolinera Av. Norte 14', m);
      expect(corto.length).toBeLessThanOrEqual(70);
      expect(corto.startsWith(`Gasolinera Av. Norte 14, ${m.slice(0, 15)}`)).toBe(true);
      const largo = tituloFicha(calle, m);
      expect(largo.length).toBeLessThanOrEqual(70);
      expect(largo).toMatch(/^Gasolinera Carretera Federal…, /);
      expect(largo).toContain(m.slice(0, 15));
    }
  });

  it('ficha: al recortar la calle se conserva el número, que distingue a las de la misma calle', () => {
    const calle = 'Gasolinera Blvd. Miguel Hidalgo y Costilla (carretera Ribereña)';
    const [a, b] = ['1200', '3450'].map((numero) =>
      tituloFicha(`${calle} ${numero}`, 'Reynosa', { numero, colonia: 'Col. Centro' }),
    );
    expect(a).toMatch(/^Gasolinera Blvd\. Miguel Hidalgo.*… 1200, Reynosa \| gasofacil$/);
    expect(b).toContain('… 3450, Reynosa');
    for (const t of [a!, b!]) expect(t.length).toBeLessThanOrEqual(70);
    // Un «número» larguísimo del DENUE no desplaza a la calle ni al municipio.
    const raro = tituloFicha(`${calle} Lote 4 Manzana 12 Esquina Con Calle Norte`, 'Reynosa', {
      numero: 'LOTE 4 MANZANA 12 ESQUINA CON CALLE NORTE',
      colonia: null,
    });
    expect(raro.length).toBeLessThanOrEqual(70);
    expect(raro).toMatch(/^Gasolinera Blvd\. Miguel Hidalgo.*, Reynosa \| gasofacil$/);
  });

  it('ficha: un número sin calle no se toma del permiso', () => {
    const m = 'Heroica Villa Tezoatlán de Segura y Luna, Cuna de la Independencia de Oaxaca';
    const n = 'Gasolinera PL/12345/EXP/ES/2015';
    expect(tituloFicha(n, m, { numero: '45', colonia: null })).toBe(tituloFicha(n, m));
  });

  it('ficha: sin número, la colonia distingue a las de la misma calle', () => {
    const t = (colonia: string | null, numero: string | null = null) =>
      tituloFicha('Gasolinera Av. Central', 'Ecatepec', { numero, colonia });
    expect(t('Col. Valle')).toBe(
      'Gasolinera Av. Central, Col. Valle, Ecatepec: precio hoy | gasofacil',
    );
    expect(t('Col. Jardines de Morelos')).toBe(
      'Gasolinera Av. Central, Col. Jardines de Morelos, Ecatepec: precio hoy',
    );
    // Con número no hace falta; si no cabe junto con «precio», queda el título de siempre.
    const igual = tituloFicha('Gasolinera Av. Central', 'Ecatepec');
    expect(t('Col. Valle', '12')).toBe(igual);
    expect(t(null)).toBe(igual);
    expect(t('Fraccionamiento Ampliación Jardines de Morelos Sección Montes')).toBe(igual);
  });

  it('municipio y estado', () => {
    expect(tituloMunicipio('Tijuana', 'Baja California')).toBe(
      'Gasolineras en Tijuana, Baja California: precios de hoy | gasofacil',
    );
    expect(tituloEstado('Jalisco')).toBe('Gasolineras en Jalisco: precios de hoy | gasofacil');
  });

  it('los títulos de municipio y estado tampoco pasan del tope con nombres largos', () => {
    const t = tituloMunicipio('Dolores Hidalgo Cuna de la Independencia Nacional', 'Guanajuato');
    expect(t.length).toBeLessThanOrEqual(70);
    expect(t).toMatch(/^Gasolineras en Dolores Hidalgo/);
    expect(t).toMatch(/\| gasofacil$/);
    expect(tituloEstado('Coahuila de Zaragoza').length).toBeLessThanOrEqual(70);
  });

  it('las descripciones llevan una cifra real y la fecha del dato', () => {
    const d = descripcionFicha({
      nombre: 'Gasolinera Av. Juárez',
      municipio: 'Tijuana',
      regular: 2345,
      fecha: '2026-12-24',
    });
    expect(d).toContain('$23.45');
    expect(d).toContain('24 de diciembre de 2026');
    expect(
      descripcionFicha({ nombre: 'X', municipio: 'Y', regular: null, fecha: '2026-12-24' }),
    ).not.toContain('$');
    const m = descripcionMunicipio({
      municipio: 'Tijuana',
      estado: 'Baja California',
      n: 250,
      minimo: 2199,
      promedio: 2299,
      fecha: '2026-12-24',
    });
    expect(m).toContain('250');
    expect(m).toContain('$21.99');
    expect(m).toContain('250 gasolineras');
    // Con la más barata en duda (RN-02) va el promedio, para que la descripción lleve una cifra.
    const duda = { estado: 'Sonora', n: 9, minimo: null, promedio: 2299, fecha: '2026-12-24' };
    expect(descripcionMunicipio({ ...duda, municipio: 'Nogales' })).toContain(
      'La regular promedia $22.99.',
    );
    expect(descripcionEstado(duda)).toContain('La regular promedia $22.99.');
    expect(descripcionEstado({ ...duda, minimo: 2199 })).not.toContain('promedia');
    const una = { estado: 'Sonora', n: 1, minimo: null, promedio: null, fecha: '2026-12-24' };
    expect(descripcionEstado(una)).not.toContain('$');
    expect(descripcionMunicipio({ ...una, municipio: 'Átil' })).toMatch(/^1 gasolinera en Átil/);
    expect(descripcionEstado(una)).toContain('en 1 gasolinera de Sonora');
  });

  it('la distancia no dice 0 m ni 1000 m', () => {
    expect(distancia(3)).toBe('a menos de 10 m');
    expect(distancia(344)).toBe('a 340 m');
    expect(distancia(996)).toBe('a 1.0 km');
    expect(distancia(1250)).toBe('a 1.3 km');
  });
});

describe('rótulo en pantalla', () => {
  it('el permiso va sin su terminación, y la calle tal cual', () => {
    expect(rotulo('Gasolinera PL/19027/EXP/ES/2016')).toEqual({
      titulo: 'Gasolinera PL/19027',
      sinCalle: true,
    });
    // CNE/PL/708 y PL/708 son permisos distintos: el prefijo se queda.
    expect(rotulo('Gasolinera CNE/PL/708/EXP/ES/2026', true).titulo).toBe('Gasolinera CNE/PL/708');
    expect(rotulo('Gasolinera Av. Juárez 107')).toEqual({
      titulo: 'Gasolinera Av. Juárez 107',
      sinCalle: false,
    });
  });
  it('en una lista la calle va sin «Gasolinera»', () => {
    expect(rotulo('Gasolinera Av. Juárez 107', true).titulo).toBe('Av. Juárez 107');
  });
  it('un permiso con otra forma se muestra completo', () => {
    expect(rotulo('Gasolinera XX-1').titulo).toBe('Gasolinera XX-1');
  });
  it('fecha corta y texto plano para filtrar', () => {
    expect(fechaCorta('2026-12-05')).toBe('5 dic');
    expect(plano('  Michoacán ÑUÑO ')).toBe('michoacan nuno');
  });
});
