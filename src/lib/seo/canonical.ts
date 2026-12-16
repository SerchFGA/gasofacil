/** URL canónica absoluta con barra final (skill seo-programatico). */
export function canonicalDe(ruta: string, sitio: URL | string): string {
  const url = new URL(ruta, sitio);
  url.search = '';
  url.hash = '';
  if (!url.pathname.endsWith('/') && !/\.[a-z0-9]+$/i.test(url.pathname)) url.pathname += '/';
  return url.toString();
}
