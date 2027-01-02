// JSON-LD por tipo de página (skill seo-programatico, RF-009). Solo arma objetos: la página los
// imprime con `scriptLd`, que escapa `<` para que ningún texto cierre la etiqueta.

type Ld = Record<string, unknown>;

const PRODUCTOS: Record<string, string> = {
  regular: 'Gasolina regular',
  premium: 'Gasolina premium',
  diesel: 'Diésel',
};

const abs = (sitio: string, ruta: string) => new URL(ruta, sitio).toString();

export function migasLd(sitio: string, migas: { nombre: string; ruta: string }[]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: migas.map((m, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: m.nombre,
      item: abs(sitio, m.ruta),
    })),
  };
}

export interface DatosEstacionLd {
  sitio: string;
  ruta: string;
  nombre: string;
  permiso: string;
  lat: number | null;
  lon: number | null;
  direccion: { calle: string | null; colonia: string | null; cp: string | null } | null;
  municipio: string | null;
  estado: string | null;
  precios: { producto: string; centavos: number }[];
  /** Fecha del dato de la CNE: el `validFrom` de cada oferta. */
  fecha: string;
}

export function estacionLd(d: DatosEstacionLd): Ld & { makesOffer: Ld[] } {
  const url = abs(d.sitio, d.ruta);
  const ld: Ld & { makesOffer: Ld[] } = {
    '@context': 'https://schema.org',
    '@type': 'GasStation',
    '@id': `${url}#estacion`,
    name: d.nombre,
    url,
    identifier: d.permiso,
    makesOffer: d.precios.map((p) => ({
      '@type': 'Offer',
      name: PRODUCTOS[p.producto] ?? p.producto,
      validFrom: d.fecha.slice(0, 10),
      priceSpecification: {
        '@type': 'UnitPriceSpecification',
        price: (p.centavos / 100).toFixed(2),
        priceCurrency: 'MXN',
        unitCode: 'LTR',
        unitText: 'litro',
      },
    })),
  };
  if (d.precios.length === 0) delete (ld as Ld).makesOffer;
  if (d.lat !== null && d.lon !== null)
    ld.geo = { '@type': 'GeoCoordinates', latitude: d.lat, longitude: d.lon };
  if (d.direccion?.calle) {
    const dir: Ld = {
      '@type': 'PostalAddress',
      streetAddress: d.direccion.calle,
      addressCountry: 'MX',
    };
    if (d.municipio) dir.addressLocality = d.municipio;
    if (d.estado) dir.addressRegion = d.estado;
    if (d.direccion.cp) dir.postalCode = d.direccion.cp;
    ld.address = dir;
  }
  return ld;
}

export function sitioLd(sitio: string): [Ld, Ld] {
  const url = abs(sitio, '/');
  return [
    {
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      '@id': `${url}#sitio`,
      name: 'gasofacil',
      url,
      inLanguage: 'es-MX',
    },
    {
      '@context': 'https://schema.org',
      '@type': 'Organization',
      '@id': `${url}#organizacion`,
      name: 'gasofacil',
      url,
    },
  ];
}

/**
 * La que declara la CNE en datos.gob.mx/dataset/petroliferos, que incluye los precios por permiso y
 * día (visto el 2026-12-30). El XML diario no trae licencia propia: que le aplica la misma es una
 * inferencia. Pide dar crédito y decir qué se cambió.
 */
export const LICENCIA_DATOS = 'https://creativecommons.org/licenses/by/4.0/';

/**
 * El conjunto es el de la CNE, no el de gasofacil: `license` es una concesión a terceros, y los
 * promedios, el historial y los avisos propios no se conceden.
 */
export function datasetLd(d: { sitio: string; ruta: string; nombre: string; fecha: string }): Ld {
  return {
    '@context': 'https://schema.org',
    '@type': 'Dataset',
    name: d.nombre,
    description: `${d.nombre}, por estación, con el dato diario de la Comisión Nacional de Energía. Los promedios, el historial y los avisos de gasofacil no son parte de este conjunto.`,
    url: abs(d.sitio, d.ruta),
    dateModified: d.fecha.slice(0, 10),
    inLanguage: 'es-MX',
    license: LICENCIA_DATOS,
    // El archivo público que descarga la ingesta (scripts/ingesta/main.ts).
    isBasedOn: 'https://publicacionexterna.azurewebsites.net/publicaciones/prices',
    creator: {
      // No `GovernmentOrganization`: Search Console la rechaza aquí (2026-12-30).
      '@type': 'Organization',
      name: 'Comisión Nacional de Energía',
      url: 'https://www.gob.mx/cne',
    },
    publisher: { '@type': 'Organization', name: 'gasofacil', url: abs(d.sitio, '/') },
    spatialCoverage: { '@type': 'Place', name: 'México' },
  };
}

export function articuloLd(d: { sitio: string; ruta: string; titulo: string; fecha: string }): Ld {
  const autor = { '@type': 'Organization', name: 'gasofacil', url: abs(d.sitio, '/') };
  return {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: d.titulo,
    url: abs(d.sitio, d.ruta),
    dateModified: d.fecha,
    inLanguage: 'es-MX',
    author: autor,
    publisher: autor,
  };
}

/** Una nota con fecha (RF-021): `cambiada` es la última vez que se revisó contra su fuente. */
export function noticiaLd(d: {
  sitio: string;
  ruta: string;
  titulo: string;
  publicada: string;
  cambiada: string;
}): Ld {
  return {
    ...articuloLd({ ...d, fecha: d.cambiada }),
    '@type': 'NewsArticle',
    datePublished: d.publicada,
    image: [abs(d.sitio, '/compartir.png')],
  };
}

export function calculadoraLd(
  sitio: string,
  name = 'Calculadora para llenar el tanque',
  ruta = '/calculadora/',
): Ld {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    name,
    url: new URL(ruta, sitio).href,
    applicationCategory: 'UtilitiesApplication',
    operatingSystem: 'Any',
    inLanguage: 'es-MX',
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'MXN' },
  };
}

/** Solo con preguntas visibles en la página. */
export function preguntasLd(preguntas: { p: string; r: string }[]): Ld {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: preguntas.map(({ p, r }) => ({
      '@type': 'Question',
      name: p,
      acceptedAnswer: { '@type': 'Answer', text: r },
    })),
  };
}

/** Texto para `<script type="application/ld+json">`; `<` va escapado. */
export function scriptLd(ld: unknown): string {
  return JSON.stringify(ld).replace(/</g, '\\u003c');
}
