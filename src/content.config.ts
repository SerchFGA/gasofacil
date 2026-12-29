// Contenido editorial. Una guía de facturación sale solo de lo que dice la marca en su sitio (skill
// guia-facturacion): si la marca no publica un plazo, `plazo` es nulo y la página
// lo dice. Si no se pudo ver todo el portal, `plazo_sin_ver` evita afirmar que no lo publica.
import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

const https = z.string().startsWith('https://');

const facturacion = defineCollection({
  loader: glob({ pattern: '*.md', base: './src/content/facturacion' }),
  schema: z.object({
    marca: z.string(),
    /** Orden en el índice: por búsquedas al mes. */
    orden: z.number().int(),
    /** Dónde se empieza: el portal, o la lista oficial cuando cada estación usa el suyo. */
    portal: https,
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

export const collections = { facturacion };
