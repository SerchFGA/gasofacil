// Quien recorta la dirección de una ficha llega aquí: la lista de estados vive en el inicio.
import type { APIRoute } from 'astro';

export const prerender = false;
export const GET: APIRoute = ({ redirect }) => redirect('/#estados', 301);
