// Qué suscripción se acepta (T-015). El Worker pide la dirección que da el navegador: solo puede ser
// de un servicio de avisos conocido. Se revisa al guardar y otra vez al enviar.
import { deBase64url } from './base64url';
import type { LlavesNavegador } from './cifrado';

const EXACTOS = ['fcm.googleapis.com', 'updates.push.services.mozilla.com'];
const SUFIJOS = ['.push.apple.com', '.notify.windows.com'];
const LARGO_MAXIMO = 1024;

export function esDireccionDeAvisos(texto: unknown): texto is string {
  if (typeof texto !== 'string' || texto.length > LARGO_MAXIMO) return false;
  let u: URL;
  try {
    u = new URL(texto);
  } catch {
    return false;
  }
  // `href` igual al texto: sin espacios, mayúsculas raras ni nada que el navegador no mandaría.
  return (
    u.href === texto &&
    u.protocol === 'https:' &&
    u.port === '' &&
    u.username === '' &&
    u.password === '' &&
    u.hash === '' &&
    u.pathname.length > 1 &&
    (EXACTOS.includes(u.hostname) || SUFIJOS.some((s) => u.hostname.endsWith(s)))
  );
}

/** Las llaves del navegador si sirven para cifrar; si no, null. */
export async function leerLlaves(v: unknown): Promise<LlavesNavegador | null> {
  const { p256dh, auth } = (v ?? {}) as Record<string, unknown>;
  if (typeof p256dh !== 'string' || typeof auth !== 'string') return null;
  if (p256dh.length !== 87 || auth.length !== 22) return null;
  try {
    const curva = { name: 'ECDH', namedCurve: 'P-256' };
    await crypto.subtle.importKey('raw', deBase64url(p256dh), curva, false, []);
    if (deBase64url(auth).length !== 16) return null;
    return { p256dh, auth };
  } catch {
    return null;
  }
}
