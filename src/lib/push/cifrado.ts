// Cifrado de un aviso para un solo navegador (T-015, RFC 8291 y 8188): el servicio que lo entrega
// (Google, Mozilla, Apple o Microsoft) no puede leerlo. Con Web Crypto, sin dependencias. La prueba
// lo compara byte por byte con el ejemplo del RFC.
import { deBase64url } from './base64url';

export interface LlavesNavegador {
  /** Llave pública del navegador (65 bytes) y su secreto de autenticación (16), en base64url. */
  p256dh: string;
  auth: string;
}

const CURVA = { name: 'ECDH', namedCurve: 'P-256' } as const;
const REGISTRO = 4096;
/** Lo que cabe en un registro: sin su marca final ni la autenticación, y sin la cabecera. */
const MAXIMO = 3993;
const bytes = (t: string) => new TextEncoder().encode(t);

function unir(...partes: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const todo = new Uint8Array(partes.reduce((n, p) => n + p.length, 0));
  let i = 0;
  for (const p of partes) {
    todo.set(p, i);
    i += p.length;
  }
  return todo;
}

async function hkdf(secreto: Uint8Array, sal: Uint8Array, info: Uint8Array, largo: number) {
  const llave = await crypto.subtle.importKey('raw', unir(secreto), 'HKDF', false, ['deriveBits']);
  const algoritmo = { name: 'HKDF', hash: 'SHA-256', salt: unir(sal), info: unir(info) };
  return new Uint8Array(await crypto.subtle.deriveBits(algoritmo, llave, largo * 8));
}

/** El cuerpo `aes128gcm` del aviso. `fijo` es solo para la prueba del RFC. */
export async function cifrar(
  texto: string,
  llaves: LlavesNavegador,
  fijo?: { par: CryptoKeyPair; sal: Uint8Array },
): Promise<Uint8Array<ArrayBuffer>> {
  const claro = bytes(texto);
  if (claro.length > MAXIMO) throw new Error('el aviso no cabe');
  const navegador = deBase64url(llaves.p256dh);
  const sal = fijo?.sal ?? crypto.getRandomValues(new Uint8Array(16));
  const par =
    fijo?.par ?? ((await crypto.subtle.generateKey(CURVA, true, ['deriveBits'])) as CryptoKeyPair);
  const propia = new Uint8Array(
    (await crypto.subtle.exportKey('raw', par.publicKey)) as ArrayBuffer,
  );
  const publica = await crypto.subtle.importKey('raw', navegador, CURVA, false, []);
  const compartido = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: 'ECDH', public: publica } as unknown as SubtleCryptoDeriveKeyAlgorithm,
      par.privateKey,
      256,
    ),
  );
  const material = await hkdf(
    compartido,
    deBase64url(llaves.auth),
    unir(bytes('WebPush: info\0'), navegador, propia),
    32,
  );
  const llave = await hkdf(material, sal, bytes('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(material, sal, bytes('Content-Encoding: nonce\0'), 12);
  const aes = await crypto.subtle.importKey('raw', llave, 'AES-GCM', false, ['encrypt']);
  const cifrado = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: nonce },
    aes,
    // El 2 marca el último registro.
    unir(claro, Uint8Array.of(2)),
  );
  const tamano = new Uint8Array(4);
  new DataView(tamano.buffer).setUint32(0, REGISTRO);
  return unir(sal, tamano, Uint8Array.of(propia.length), propia, new Uint8Array(cifrado));
}
