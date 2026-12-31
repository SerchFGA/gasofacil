// Firma VAPID (T-015, RFC 8292): le dice al servicio de avisos quién manda. La llave privada vive
// solo en el secreto `VAPID_PRIVADA` de Cloudflare; aquí nunca se escribe ni va en un error.
import { aBase64url } from './base64url';

const CONTACTO = 'https://gasofacil.mx';
/** El RFC admite hasta 24 horas; la mitad deja margen para relojes distintos. */
const VIGENCIA_S = 12 * 3600;
const ES256 = { name: 'ECDSA', namedCurve: 'P-256' } as const;
const json = (v: unknown) => aBase64url(new TextEncoder().encode(JSON.stringify(v)));

/** Devuelve la cabecera `Authorization` para una dirección de avisos. */
export type Firmar = (direccion: string) => Promise<string>;

/** Una firma por servicio, que se reutiliza en toda la corrida. */
export async function firmador(privadaJwk: string, publica: string, ahora: Date): Promise<Firmar> {
  const llave = await importar(privadaJwk, publica);
  const listas = new Map<string, Promise<string>>();
  return (direccion) => {
    const aud = new URL(direccion).origin;
    let cabecera = listas.get(aud);
    if (!cabecera) listas.set(aud, (cabecera = firmar(llave, publica, aud, ahora)));
    return cabecera;
  };
}

async function importar(privadaJwk: string, publica: string): Promise<CryptoKey> {
  try {
    const { x, y, d } = JSON.parse(privadaJwk) as Record<'x' | 'y' | 'd', string>;
    const jwk = { kty: 'EC', crv: 'P-256', x, y };
    const abierta = await crypto.subtle.importKey('jwk', jwk, ES256, true, ['verify']);
    const cruda = new Uint8Array((await crypto.subtle.exportKey('raw', abierta)) as ArrayBuffer);
    if (aBase64url(cruda) !== publica) throw new Error();
    return await crypto.subtle.importKey('jwk', { ...jwk, d }, ES256, false, ['sign']);
  } catch {
    // Sin la causa: su mensaje puede traer parte de la llave.
    throw new Error('la llave de avisos no sirve o no hace par con la pública');
  }
}

async function firmar(llave: CryptoKey, publica: string, aud: string, ahora: Date) {
  const exp = Math.floor(ahora.getTime() / 1000) + VIGENCIA_S;
  const cuerpo = `${json({ typ: 'JWT', alg: 'ES256' })}.${json({ aud, exp, sub: CONTACTO })}`;
  const firma = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    llave,
    new TextEncoder().encode(cuerpo),
  );
  return `vapid t=${cuerpo}.${aBase64url(new Uint8Array(firma))}, k=${publica}`;
}
