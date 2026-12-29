// XML de los sitemaps (T-010, RF-009, skill seo-programatico). Funciones puras. `lastmod` es la
// fecha del último cambio real de precio, nunca la del build; sin ella no se pone.

export interface EntradaSitemap {
  ruta: string;
  cambio?: string | null;
}

const CABEZA = '<?xml version="1.0" encoding="UTF-8"?>';
const ESPACIO = 'xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"';

const escapar = (t: string) =>
  t.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const absoluta = (ruta: string, sitio: URL | string) => escapar(new URL(ruta, sitio).toString());

export function urlset(entradas: EntradaSitemap[], sitio: URL | string): string {
  const filas = entradas.map(
    (e) =>
      `<url><loc>${absoluta(e.ruta, sitio)}</loc>${e.cambio ? `<lastmod>${e.cambio}</lastmod>` : ''}</url>`,
  );
  return `${CABEZA}\n<urlset ${ESPACIO}>\n${filas.join('\n')}\n</urlset>\n`;
}

/** Las partes del índice: las páginas fijas, la geografía y las fichas de cada estado publicado. */
export function indiceSitemaps(estados: string[], sitio: URL | string): string {
  const partes = ['estaticas', 'geografia', ...estados.map((c) => `estaciones-${c}`)];
  const filas = partes.map(
    (p) => `<sitemap><loc>${absoluta(`/sitemap-${p}.xml`, sitio)}</loc></sitemap>`,
  );
  return `${CABEZA}\n<sitemapindex ${ESPACIO}>\n${filas.join('\n')}\n</sitemapindex>\n`;
}
