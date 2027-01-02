// Páginas sin dato propio en la ruta: el inicio, «cerca de mí», la calculadora, el viaje, las rutas, las guías, las noticias, el precio en 2027, las fuentes, el aviso de privacidad, las marcas y
// las guías de facturación, con la fecha en que se verificó cada una.
import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { leerPromedioMarcas } from '../lib/datos/consultas';
import { baseDatos } from '../lib/datos/entorno';
import { responderSitemap } from '../lib/datos/respuesta-sitemap';
import { MARCAS } from '../lib/marcas/marcas';
import { RUTAS } from '../lib/rutas';
import { urlset } from '../lib/seo/sitemaps';
import { AVISO_ACTUALIZADO } from '../lib/seo/textos';

export const prerender = false;
export const GET: APIRoute = (contexto) =>
  responderSitemap(contexto, async (sitio) => {
    const guias = (await getCollection('facturacion')).map((g) => ({
      ruta: `/facturacion/${g.id}/`,
      cambio: g.data.verificado_el,
    }));
    const cortas = (await getCollection('guias')).map((g) => ({
      ruta: `/guias/${g.id}/`,
      cambio: g.data.verificado_el,
    }));
    const notas = (await getCollection('noticias')).map((n) => ({
      ruta: `/noticias/${n.id}/`,
      cambio: n.data.verificado_el,
    }));
    const ultima =
      guias
        .map((g) => g.cambio)
        .sort()
        .at(-1) ?? null;
    // La misma regla que indexa la página: con promedio, que pide más de una estación con precio.
    const promedios = await leerPromedioMarcas(baseDatos(), MARCAS);
    return urlset(
      [
        { ruta: '/' },
        { ruta: '/cerca/' },
        { ruta: '/calculadora/' },
        { ruta: '/calculadora/viaje/' },
        { ruta: '/rutas/' },
        ...RUTAS.map((r) => ({ ruta: r.ruta })),
        { ruta: '/precio-gasolina-2027/' },
        { ruta: '/fuentes/' },
        { ruta: '/guias/' },
        ...cortas,
        { ruta: '/noticias/' },
        { ruta: '/noticias/precios-de-la-semana/' },
        ...notas,
        { ruta: '/facturacion/', cambio: ultima },
        ...guias,
        { ruta: '/marcas/' },
        ...MARCAS.filter((m) => (promedios[m.id]?.n ?? 0) > 1).map((m) => ({ ruta: m.ruta })),
        { ruta: '/privacidad/', cambio: AVISO_ACTUALIZADO },
      ],
      sitio,
    );
  });
