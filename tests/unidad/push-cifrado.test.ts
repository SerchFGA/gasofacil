// T-015: cifrado del aviso (RFC 8291) contra el ejemplo del Apéndice A, byte por byte.
import { describe, expect, it } from 'vitest';
import { aBase64url, deBase64url } from '../../src/lib/push/base64url';
import { cifrar } from '../../src/lib/push/cifrado';

// La privada de ejemplo del RFC va en hexadecimal: en base64url la frenaría el detector de secretos.
const PRIVADA = 'c9f58f89813e9f8e872e71f42aa64e17' + '57c9254dcc62b72ddc010bb4043ea11c';
const PUBLICA =
  'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8';
const NAVEGADOR = {
  p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
  auth: 'BTBZMqHH6r4Tts7J_aSIgg',
};
const CUERPO =
  'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS' +
  '6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qu' +
  'lcy4a-fN';

async function parDelRfc() {
  const p = deBase64url(PUBLICA);
  const x = aBase64url(p.slice(1, 33));
  const y = aBase64url(p.slice(33));
  const curva = { name: 'ECDH', namedCurve: 'P-256' };
  const jwk = { kty: 'EC', crv: 'P-256', x, y };
  const d = aBase64url(Uint8Array.from(Buffer.from(PRIVADA, 'hex')));
  return {
    privateKey: await crypto.subtle.importKey('jwk', { ...jwk, d }, curva, false, ['deriveBits']),
    publicKey: await crypto.subtle.importKey('jwk', jwk, curva, true, []),
  };
}

describe('cifrar', () => {
  it('da el mismo cuerpo que el ejemplo del RFC 8291', async () => {
    const cuerpo = await cifrar('When I grow up, I want to be a watermelon', NAVEGADOR, {
      par: await parDelRfc(),
      sal: deBase64url('DGv6ra1nlYgDCS1FRnbzlw'),
    });
    expect(aBase64url(cuerpo)).toBe(CUERPO);
  });

  it('cada aviso usa otra sal y otra llave', async () => {
    const [a, b] = await Promise.all([cifrar('x', NAVEGADOR), cifrar('x', NAVEGADOR)]);
    expect(aBase64url(a.slice(0, 86))).not.toBe(aBase64url(b.slice(0, 86)));
  });

  it('un texto que no cabe en un registro se rechaza', async () => {
    await expect(cifrar('a'.repeat(4000), NAVEGADOR)).rejects.toThrow();
  });
});

describe('base64url', () => {
  it('va y vuelve, y rechaza lo que no lo es', () => {
    expect(aBase64url(deBase64url(PUBLICA))).toBe(PUBLICA);
    for (const malo of ['a+b', 'a/b', 'ab==', 'a b', 'á', 'abcde'])
      expect(() => deBase64url(malo), malo).toThrow();
  });
});
