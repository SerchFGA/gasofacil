// Contenido editorial. Una guía de facturación sale solo de lo que dice la marca en su sitio (skill
// guia-facturacion): si la marca no publica un plazo, `plazo` es nulo y la página
// lo dice. Si no se pudo ver todo el portal, `plazo_sin_ver` evita afirmar que no lo publica.
import { defineCollection } from 'astro:content';
import { TEMAS } from './lib/escenas';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

const https = z.string().startsWith('https://');

const facturacion = defineCollection({
  loader: glob({ pattern: '*.md', base: './src/content/facturacion' }),
  schema: z.object({
    marca: z.string(),
    /** Orden en el índice: por búsquedas al mes; las que no se han medido van al final. */
    orden: z.number().int(),
    /** Dónde se empieza: el portal, o la lista oficial cuando cada estación usa el suyo. */
    portal: https,
    /** Texto del botón, si lo que se enlaza no es un portal. */
    boton: z.string().optional(),
    resumen: z.string(),
    requisitos: z.array(z.string()).min(1),
    plazo: z.string().nullable(),
    plazo_sin_ver: z.boolean().default(false),
    plazo_detalle: z.string(),
    pasos: z.array(z.string()).min(2),
    preguntas: z.array(z.object({ p: z.string(), r: z.string() })).min(2),
    fuentes: z.array(z.object({ nombre: z.string(), url: https })).min(1),
    verificado_el: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  }),
});

/** Guías cortas (T-019). Ningún precio va escrito: la cifra sale del dato del día (src/lib/guias.ts). */
const guias = defineCollection({
  loader: glob({ pattern: '*.md', base: './src/content/guias' }),
  schema: z.object({
    titulo: z.string(),
    titulo_seo: z.string(),
    descripcion: z.string(),
    orden: z.number().int(),
    dato: z.enum(['premium', 'litro', 'llantas', 'frontera', 'tanque']),
    respuesta: z.string(),
    /** El dibujo y la palabra del tema (src/lib/escenas.ts). */
    tema: z.enum(TEMAS),
    secciones: z
      .array(
        z.object({
          titulo: z.string(),
          parrafos: z.array(z.string()).default([]),
          lista: z.array(z.string()).default([]),
        }),
      )
      .min(1),
    preguntas: z.array(z.object({ p: z.string(), r: z.string() })).min(2),
    fuentes: z.array(z.object({ nombre: z.string(), url: https })).min(1),
    verificado_el: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  }),
});

/**
 * Noticias (T-022, RF-021). Cada cifra sale de un documento oficial que se abrió en `verificado_el`; la
 * nota lleva su fecha y no promete un precio de hoy: ese vive en /noticias/precios-de-la-semana/.
 */
const fechaTexto = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const noticias = defineCollection({
  loader: glob({ pattern: '*.md', base: './src/content/noticias' }),
  schema: z.object({
    titulo: z.string(),
    titulo_seo: z.string(),
    descripcion: z.string(),
    publicada: fechaTexto,
    /** Entre notas del mismo día. */
    orden: z.number().int(),
    respuesta: z.string(),
    /** El dibujo y la palabra del tema (src/lib/escenas.ts). */
    tema: z.enum(TEMAS),
    tabla: z
      .object({
        titulo: z.string(),
        columnas: z.array(z.string()).min(2),
        filas: z.array(z.array(z.string()).min(2)).min(1),
      })
      .optional(),
    secciones: z
      .array(
        z.object({
          titulo: z.string(),
          parrafos: z.array(z.string()).default([]),
          lista: z.array(z.string()).default([]),
        }),
      )
      .min(1),
    enlaces: z.array(z.object({ texto: z.string(), ruta: z.string().startsWith('/') })).min(1),
    fuentes: z.array(z.object({ nombre: z.string(), url: https })).min(1),
    verificado_el: fechaTexto,
  }),
});

export const collections = { facturacion, guias, noticias };
