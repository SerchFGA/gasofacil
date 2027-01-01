// RF-004: el punto de «Ir con Google Maps» y «Ir con Waze». Se aparta del de la CNE solo si
// OpenStreetMap y el DENUE coinciden contra ella.
import { describe, expect, it } from 'vitest';
import parametros from '../../config/parametros.json';
import { DESCARTADOS, elegirPuntos, leerOsm, type Punto } from '../../scripts/navegacion/elegir.ts';
import datos from '../../src/lib/navegacion/puntos.json';
import { puntoParaLlegar } from '../../src/lib/navegacion/punto';

// Metros a grados cerca de los 19° N.
const m = (norte: number, este: number): Punto => ({
  lat: Number((19 + norte / 111_195).toFixed(7)),
  lon: Number((-98 + este / 105_137).toFixed(7)),
});
const CNE = m(0, 0);
const elegir = (cne: Punto[], osm: Punto[], denue: Punto[]) =>
  elegirPuntos({ cne, osm, denue }, parametros);

describe('elegirPuntos', () => {
  it('mueve el pin si OpenStreetMap y el DENUE coinciden contra la CNE', () => {
    expect(elegir([CNE], [m(0, 45)], [m(5, 40)])).toEqual([{ cne: CNE, osm: m(0, 45) }]);
  });
  it('no lo mueve si el DENUE le da la razón a la CNE, o si la diferencia es poca', () => {
    expect(elegir([CNE], [m(0, 45)], [m(0, 5)])).toEqual([]);
    expect(elegir([CNE], [m(0, 45)], [m(0, 25)])).toEqual([]);
  });
  it('no lo mueve sin testigo, o con dos unidades del DENUE cerca', () => {
    expect(elegir([CNE], [m(0, 45)], [])).toEqual([]);
    expect(elegir([CNE], [m(0, 45)], [m(5, 40), m(90, 0)])).toEqual([]);
  });
  it('no lo mueve si el DENUE queda lejos de los dos, aunque quede menos lejos de OpenStreetMap', () => {
    expect(elegir([CNE], [m(0, 45)], [m(60, 60)])).toEqual([]);
  });
  it('no lo mueve si OpenStreetMap coincide más con la CNE que con el DENUE', () => {
    expect(elegir([CNE], [m(0, 20)], [m(0, 62)])).toEqual([]);
  });
  it('no cuenta dos veces un punto de OpenStreetMap copiado del DENUE', () => {
    expect(elegir([CNE], [m(0, 45)], [m(0, 45)])).toEqual([]);
  });
  it('revisa los alrededores también desde el punto nuevo', () => {
    expect(elegir([CNE, m(0, 180)], [m(0, 45)], [m(5, 40)])).toEqual([]);
    expect(elegir([CNE], [m(0, 45), m(0, 180)], [m(5, 40)])).toEqual([]);
    expect(elegir([CNE], [m(0, 45)], [m(5, 40), m(0, 180)])).toEqual([]);
    expect(elegir([CNE], [m(0, 45)], [m(5, 40), m(0, -140)])).toEqual([]);
  });
  it('no lo mueve si hay otra estación u otra gasolinera cerca: podría ser la de enfrente', () => {
    expect(elegir([CNE, m(0, 90)], [m(0, 45)], [m(5, 40)])).toEqual([]);
    expect(elegir([CNE], [m(0, 45), m(0, -60)], [m(5, 40)])).toEqual([]);
  });
  it('no lo mueve muy poco ni demasiado', () => {
    expect(elegir([CNE], [m(0, 8)], [m(0, 20)])).toEqual([]);
    expect(elegir([CNE], [m(0, 130)], [m(0, 130)])).toEqual([]);
  });
});

describe('leerOsm', () => {
  const nodo = (id: number, p: Punto, tags = {}) => ({ type: 'node', id, ...p, tags });
  it('usa el centro del polígono y descarta el nodo repetido junto a él', () => {
    const via = { type: 'way', id: 1, center: m(0, 0), tags: { name: 'Persona Inventada' } };
    const r = leerOsm({ elements: [nodo(2, m(0, 10)), via, nodo(3, m(0, 500))] }, parametros);
    expect(r).toEqual([m(0, 0), m(0, 500)]);
    expect(JSON.stringify(r)).not.toContain('Persona');
  });
  it('descarta las privadas, las que ya no operan y las copiadas del INEGI', () => {
    const tags = [
      { access: 'private' },
      { access: 'no' },
      { disused: 'yes' },
      { abandoned: 'yes' },
      // Copiada del DENUE: no puede ser una segunda opinión junto al DENUE.
      { source: 'INEGI:DENUE:2026-11' },
      { 'source:position': 'INEGI' },
    ];
    expect(
      leerOsm({ elements: tags.map((t, i) => nodo(i, m(0, i * 500), t)) }, parametros),
    ).toEqual([]);
  });
});

describe('DESCARTADOS', () => {
  it('donde OpenStreetMap y el DENUE quedan en lados distintos de la vía, manda la CNE', () => {
    expect(DESCARTADOS).toHaveLength(4);
    for (const d of DESCARTADOS) {
      const [lat, lon] = d.split(',').map(Number) as [number, number];
      expect(puntoParaLlegar(lat, lon)).toEqual({ destino: d, osm: false });
      // Aunque cumpla las distancias, no vuelve al regenerar el archivo.
      const al = (x: number): Punto => ({ lat: lat + x / 111_195, lon });
      const fuentes = { osm: [al(40)], denue: [al(45)] };
      expect(elegirPuntos({ cne: [al(0)], ...fuentes }, parametros)).toEqual([]);
      const cerca = { lat: lat + 1e-5, lon };
      expect(elegirPuntos({ cne: [cerca], ...fuentes }, parametros)).toHaveLength(1);
    }
  });
});

describe('puntoParaLlegar', () => {
  const [llave, valor] = Object.entries(datos.puntos)[0]!;
  const [lat, lon] = llave.split(',').map(Number) as [number, number];
  it('da el de OpenStreetMap solo para el punto exacto de la CNE que se evaluó', () => {
    expect(puntoParaLlegar(lat, lon)).toEqual({ destino: valor, osm: true });
    // La CNE corrigió su punto: el nuestro ya no aplica.
    expect(puntoParaLlegar(lat + 0.0001, lon)).toEqual({
      destino: `${lat + 0.0001},${lon}`,
      osm: false,
    });
  });
  it('el ejemplo de San Andrés Cholula queda del lado del bulevar', () => {
    expect(puntoParaLlegar(19.0253, -98.25132)).toEqual({
      destino: '19.02497,-98.25162',
      osm: true,
    });
  });
  it('el archivo se armó con los parámetros de hoy: si cambia uno, hay que regenerarlo', () => {
    const de = Object.entries(parametros).filter(([k]) => k.startsWith('NAVEGACION_'));
    expect(datos.parametros).toEqual(Object.fromEntries(de));
  });
  it('el archivo trae solo coordenadas de México, su licencia y su fecha', () => {
    expect(datos.licencia).toContain('ODbL');
    expect(datos.fecha_osm).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const n = parametros;
    for (const p of Object.entries(datos.puntos).flat()) {
      expect(p).toMatch(/^\d{2}\.\d+,-\d{2,3}\.\d+$/);
      const [la, lo] = p.split(',').map(Number) as [number, number];
      expect(la >= n.MEXICO_LAT_MIN && la <= n.MEXICO_LAT_MAX).toBe(true);
      expect(lo >= n.MEXICO_LON_MIN && lo <= n.MEXICO_LON_MAX).toBe(true);
    }
  });
});
