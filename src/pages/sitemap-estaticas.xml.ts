// Páginas sin dato propio en la ruta: el inicio, «cerca de mí», la calculadora, las fuentes, el aviso de privacidad y
// las guías de facturación, con la fecha en que se verificó cada una.
import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { responderSitemap } from '../lib/datos/respuesta-sitemap';
import { urlset } from '../lib/seo/sitemaps';
import { AVISO_ACTUALIZADO } from '../lib/seo/textos';

export const prerender = false;
export const GET: APIRoute = (contexto) =>
  responderSitemap(contexto, async (sitio) => {
    const guias = (await getCollection('facturacion')).map((g) => ({
      ruta: `/facturacion/${g.id}/`,
      cambio: g.data.verificado_el,
    }));
    const ultima =
      guias
        .map((g) => g.cambio)
        .sort()
        .at(-1) ?? null;
    return urlset(
      [
        { ruta: '/' },
        { ruta: '/cerca/' },
        { ruta: '/calculadora/' },
        { ruta: '/fuentes/' },
        { ruta: '/facturacion/', cambio: ultima },
        ...guias,
        { ruta: '/privacidad/', cambio: AVISO_ACTUALIZADO },
      ],
      sitio,
    );
  });
