// T-013 bloque 2: JSON-LD por tipo de página (RF-009, skill seo-programatico).
import { describe, expect, it } from 'vitest';
import { estacionLd, migasLd, scriptLd, sitioLd, datasetLd } from '../../src/lib/seo/jsonld';

const SITIO = 'https://gasofacil.mx';

describe('JSON-LD', () => {
  it('migas: posiciones desde 1 y URLs absolutas', () => {
    const ld = migasLd(SITIO, [
      { nombre: 'Inicio', ruta: '/' },
      { nombre: 'Baja California', ruta: '/gasolineras/baja-california/' },
    ]);
    expect(ld['@type']).toBe('BreadcrumbList');
    expect(ld.itemListElement).toEqual([
      { '@type': 'ListItem', position: 1, name: 'Inicio', item: 'https://gasofacil.mx/' },
      {
        '@type': 'ListItem',
        position: 2,
        name: 'Baja California',
        item: 'https://gasofacil.mx/gasolineras/baja-california/',
      },
    ]);
  });

  it('estación: GasStation con geo, permiso, dirección y una oferta por producto en MXN por litro', () => {
    const ld = estacionLd({
      sitio: SITIO,
      ruta: '/gasolineras/baja-california/tijuana/av-juarez-pl-1-exp-es-2015/',
      nombre: 'Gasolinera Av. Juárez',
      permiso: 'PL/1/EXP/ES/2015',
      lat: 32.5,
      lon: -117.0,
      direccion: { calle: 'Av. Juárez 120', colonia: 'Centro', cp: '22000' },
      municipio: 'Tijuana',
      estado: 'Baja California',
      precios: [
        { producto: 'regular', centavos: 2345 },
        { producto: 'diesel', centavos: 2599 },
      ],
      fecha: '2026-12-23',
    });
    expect(ld['@type']).toBe('GasStation');
    expect(ld['@id']).toBe(
      'https://gasofacil.mx/gasolineras/baja-california/tijuana/av-juarez-pl-1-exp-es-2015/#estacion',
    );
    expect(ld.identifier).toBe('PL/1/EXP/ES/2015');
    expect(ld.geo).toEqual({ '@type': 'GeoCoordinates', latitude: 32.5, longitude: -117.0 });
    expect(ld.address).toMatchObject({
      '@type': 'PostalAddress',
      streetAddress: 'Av. Juárez 120',
      addressLocality: 'Tijuana',
      addressRegion: 'Baja California',
      postalCode: '22000',
      addressCountry: 'MX',
    });
    expect(ld.makesOffer).toHaveLength(2);
    expect(ld.makesOffer[0]).toMatchObject({
      '@type': 'Offer',
      name: 'Gasolina regular',
      // validFrom es la fecha del dato de la CNE (skill seo-programatico).
      validFrom: '2026-12-23',
      priceSpecification: {
        '@type': 'UnitPriceSpecification',
        price: '23.45',
        priceCurrency: 'MXN',
        unitCode: 'LTR',
      },
    });
  });

  it('estación sin coordenadas ni dirección no inventa campos', () => {
    const ld = estacionLd({
      sitio: SITIO,
      ruta: '/x/',
      nombre: 'Gasolinera PL/2/EXP/ES/2015',
      permiso: 'PL/2/EXP/ES/2015',
      lat: null,
      lon: null,
      direccion: null,
      municipio: null,
      estado: null,
      precios: [],
      fecha: '2026-12-23',
    });
    expect(ld).not.toHaveProperty('geo');
    expect(ld).not.toHaveProperty('address');
    expect(ld).not.toHaveProperty('makesOffer');
  });

  it('inicio: WebSite y Organization; estado o inicio: Dataset con la fuente de la CNE', () => {
    const [web, org] = sitioLd(SITIO);
    expect(web['@type']).toBe('WebSite');
    expect(org['@type']).toBe('Organization');
    const ds = datasetLd({
      sitio: SITIO,
      ruta: '/',
      nombre: 'Precios de gasolina en México',
      fecha: '2026-12-24',
    });
    expect(ds['@type']).toBe('Dataset');
    expect(ds.dateModified).toBe('2026-12-24');
    expect(JSON.stringify(ds)).toContain('Comisión Nacional de Energía');
    // La que declara la CNE en datos.gob.mx (Search Console la pide desde el 2026-12-30).
    expect(ds.license).toBe('https://creativecommons.org/licenses/by/4.0/');
    // Con esa licencia va solo lo de la CNE: lo que calcula gasofacil no se licencia aquí.
    // Google solo acepta Person u Organization: marcó los subtipos el 2026-12-30.
    expect(ds.creator).toMatchObject({
      '@type': 'Organization',
      name: 'Comisión Nacional de Energía',
    });
    expect(ds.publisher).toMatchObject({ name: 'gasofacil' });
    expect(ds.description).toContain('no son parte de este conjunto');
  });

  it('el script escapa < para que un texto no cierre la etiqueta', () => {
    const html = scriptLd({ name: '</script><script>alert(1)</script>' });
    expect(html).not.toContain('</script><script>');
    expect(html).toContain('\\u003c/script');
    expect(JSON.parse(html.replace(/\\u003c/g, '<'))).toEqual({
      name: '</script><script>alert(1)</script>',
    });
  });
});
