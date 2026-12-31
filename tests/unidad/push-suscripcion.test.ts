// T-015: solo se aceptan suscripciones de los servicios de avisos de los navegadores. El Worker va a
// pedir esa dirección: una de otro sitio sería usarlo para atacar a un tercero.
import { describe, expect, it } from 'vitest';
import { esDireccionDeAvisos, leerLlaves } from '../../src/lib/push/suscripcion';

describe('esDireccionDeAvisos', () => {
  it('acepta los servicios de Chrome, Firefox, Safari y Edge', () => {
    for (const u of [
      'https://fcm.googleapis.com/fcm/send/dAbc:APA91b_x-y',
      'https://updates.push.services.mozilla.com/wpush/v2/gAAAA',
      'https://web.push.apple.com/QGk3',
      'https://wns2-by3p.notify.windows.com/w/?token=BQYAAA%3d',
    ])
      expect(esDireccionDeAvisos(u), u).toBe(true);
  });

  it('rechaza todo lo demás', () => {
    for (const u of [
      'http://fcm.googleapis.com/x',
      'https://fcm.googleapis.com.malo.mx/x',
      'https://malo.mx/fcm.googleapis.com',
      'https://xfcm.googleapis.com/x',
      'https://push.apple.com.malo.mx/x',
      'https://malopush.apple.com/x',
      'https://fcm.googleapis.com:8443/x',
      'https://u:p@fcm.googleapis.com/x',
      'https://u@fcm.googleapis.com/x',
      'https://fcm.googleapis.com/x#y',
      'https://fcm.googleapis.com/',
      'https://127.0.0.1/x',
      'https://[::1]/x',
      'https://gasofacil.mx/api/alertas/',
      'https://fcm.googleapis.com./x',
      ' https://fcm.googleapis.com/x',
      `https://fcm.googleapis.com/${'a'.repeat(2048)}`,
      '',
      'fcm.googleapis.com/x',
    ])
      expect(esDireccionDeAvisos(u), u).toBe(false);
  });
});

describe('leerLlaves', () => {
  const buenas = {
    p256dh:
      'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
    auth: 'BTBZMqHH6r4Tts7J_aSIgg',
  };
  it('acepta un punto de la curva y 16 bytes', async () => {
    expect(await leerLlaves(buenas)).toEqual(buenas);
  });
  it('rechaza lo que no lo es', async () => {
    for (const malas of [
      null,
      {},
      { ...buenas, auth: 'AAAA' },
      { ...buenas, auth: 5 },
      { ...buenas, p256dh: 'AAAA' },
      // 65 bytes, pero no es un punto de la curva.
      { ...buenas, p256dh: `B${'A'.repeat(85)}E` },
    ])
      expect(await leerLlaves(malas)).toBeNull();
  });
});
