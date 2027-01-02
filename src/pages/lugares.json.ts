// Estados, municipios, marcas y herramientas del buscador (Buscador.astro). El navegador baja la lista una vez y filtra
// ahí mismo: lo que se escribe no sale del teléfono. Solo nombres públicos del catálogo del INEGI.
import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { leerEntidades, leerLugares } from '../lib/datos/consultas';
import { baseDatos, cachear } from '../lib/datos/entorno';
import { MARCAS } from '../lib/marcas/marcas';
import type { Lugares } from '../lib/buscar';

export const prerender = false;

/** [nombre, qué es, ruta, palabras con que se encuentra] */
const HERRAMIENTAS: Lugares['paginas'] = [
  ['Cerca de mí', 'Mapa y lista', '/cerca/', 'cerca de mi cercanas'],
  [
    'Costo de un viaje',
    'Gasolina y casetas',
    '/calculadora/viaje/',
    'viaje costo casetas caseta peaje kilometros carretera ruta',
  ],
  ['Noticias', 'Impuesto, tope, multas y casetas', '/noticias/', 'noticias noticia blog'],
  [
    'Precios de la semana',
    'Cuánto subió o bajó',
    '/noticias/precios-de-la-semana/',
    'semana subio bajo cambio precios',
  ],
  ['Casetas por ruta', 'Las rutas más buscadas', '/rutas/', 'casetas rutas carretera'],
  ['Precios por marca', 'Todas las marcas', '/marcas/', 'marcas marca precios'],
  ['Calculadora', 'Llenar el tanque', '/calculadora/', 'calculadora calcular tanque litros'],
  [
    'Precio en 2027',
    'Impuesto y tope',
    '/precio-gasolina-2027/',
    '2027 impuesto ieps tope promedio nacional mexico',
  ],
  ['Facturar gasolina', 'Todas las marcas', '/facturacion/', 'facturar factura facturacion'],
];

export const GET: APIRoute = async (contexto) => {
  // Sin parámetros, como las páginas: cada query sería otra llave de la caché y otra lectura.
  if (contexto.url.search !== '') return contexto.redirect(contexto.url.pathname, 301);
  const db = baseDatos();
  const [estados, municipios] = await Promise.all([leerEntidades(db), leerLugares(db)]);
  const guias = await getCollection('facturacion');
  const cortas = await getCollection('guias');
  const notas = await getCollection('noticias');
  const paginas: Lugares['paginas'] = [
    ...MARCAS.map((m): Lugares['paginas'][number] => [
      m.nombre,
      'Precios por marca',
      m.ruta,
      m.nombre,
    ]),
    ...guias.map((g): Lugares['paginas'][number] => [
      `Facturar en ${g.data.marca}`,
      g.data.boton ? 'Pasos' : 'Portal y pasos',
      `/facturacion/${g.id}/`,
      `${g.data.marca} facturar factura facturacion`,
    ]),
    ...cortas.map((g): Lugares['paginas'][number] => [
      g.data.titulo,
      'Guía',
      `/guias/${g.id}/`,
      g.data.titulo,
    ]),
    ...notas.map((n): Lugares['paginas'][number] => [
      n.data.titulo,
      'Noticia',
      `/noticias/${n.id}/`,
      n.data.titulo,
    ]),
    ...HERRAMIENTAS,
  ];
  cachear(contexto, []);
  // Siempre fuera del buscador, también cuando SITIO_INDEXABLE se prenda: es un dato, no una página.
  const headers = { 'X-Robots-Tag': 'noindex' };
  return Response.json(
    {
      estados: estados.map((e) => [e.cve, e.nombre, e.slug]),
      municipios: municipios.map((m) => [m.cve_ent, m.nombre, m.slug, m.n]),
      paginas,
    },
    { headers },
  );
};
