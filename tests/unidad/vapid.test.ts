// T-015: la firma que identifica a gasofacil ante el servicio de avisos (RFC 8292).
import { beforeAll, describe, expect, it } from 'vitest';
import { aBase64url, deBase64url } from '../../src/lib/push/base64url';
import { firmador } from '../../src/lib/push/vapid';

const AHORA = new Date('2026-12-31T18:00:00Z');
let jwk: string;
let publica: string;
let verificar: CryptoKey;

beforeAll(async () => {
  const par = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
    'verify',
  ])) as CryptoKeyPair;
  jwk = JSON.stringify(await crypto.subtle.exportKey('jwk', par.privateKey));
  publica = aBase64url(
    new Uint8Array((await crypto.subtle.exportKey('raw', par.publicKey)) as ArrayBuffer),
  );
  verificar = par.publicKey;
});

const leer = (parte: string) =>
  JSON.parse(new TextDecoder().decode(deBase64url(parte))) as Record<string, unknown>;

describe('firmador', () => {
  it('firma para el origen del servicio, con vencimiento y contacto', async () => {
    const firmar = await firmador(jwk, publica, AHORA);
    const cabecera = await firmar('https://fcm.googleapis.com/fcm/send/abc');
    const [, t, k] = cabecera.match(/^vapid t=([^,]+), k=(.+)$/)!;
    expect(k).toBe(publica);
    const [cab, cuerpo, firma] = t!.split('.');
    expect(leer(cab!)).toEqual({ typ: 'JWT', alg: 'ES256' });
    const { aud, exp, sub } = leer(cuerpo!);
    expect(aud).toBe('https://fcm.googleapis.com');
    expect(sub).toBe('https://gasofacil.mx');
    // Como máximo 24 horas; con margen para relojes distintos.
    expect(Number(exp) - AHORA.getTime() / 1000).toBe(12 * 3600);
    expect(
      await crypto.subtle.verify(
        { name: 'ECDSA', hash: 'SHA-256' },
        verificar,
        deBase64url(firma!),
        new TextEncoder().encode(`${cab}.${cuerpo}`),
      ),
    ).toBe(true);
  });

  it('usa la misma firma para un mismo servicio, y otra para otro', async () => {
    const firmar = await firmador(jwk, publica, AHORA);
    const a = await firmar('https://fcm.googleapis.com/a');
    expect(await firmar('https://fcm.googleapis.com/b')).toBe(a);
    expect(await firmar('https://web.push.apple.com/b')).not.toBe(a);
  });

  it('una llave que no hace par con la pública no sirve, y el error no la enseña', async () => {
    const d = (JSON.parse(jwk) as { d: string }).d;
    for (const [llave, pub] of [
      [jwk, 'B'.repeat(87)],
      [`{"d":"${d}"`, publica],
      ['', publica],
    ] as const) {
      const error = await firmador(llave, pub, AHORA).then(
        () => null,
        (e: Error) => e,
      );
      expect(error).toBeInstanceOf(Error);
      expect(String(error)).not.toContain(d);
    }
  });
});
