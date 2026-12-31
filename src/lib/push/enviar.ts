// Manda un aviso cifrado a un navegador (T-015). Lo que devuelve es solo el desenlace: ni la dirección
// ni el mensaje de un error, que pueden identificar a quien lo recibe.
import parametros from '../../../config/parametros.json';
import { cifrar, type LlavesNavegador } from './cifrado';
import { esDireccionDeAvisos } from './suscripcion';
import type { Firmar } from './vapid';

export interface Mensaje {
  titulo: string;
  cuerpo: string;
}
export interface Destino extends LlavesNavegador {
  endpoint: string;
}
export type Pedir = (url: string, init: RequestInit) => Promise<Response>;

/**
 * `muerta`: el navegador ya no la usa y se borra. `espera`: el servicio pide ir más despacio.
 * `falla`: lo demás, también un redireccionamiento o que la red no responda.
 */
export type Desenlace = 'enviado' | 'muerta' | 'espera' | 'falla';

export async function enviar(
  destino: Destino,
  mensaje: Mensaje,
  firmar: Firmar,
  pedir: Pedir,
): Promise<Desenlace> {
  // Se revisa otra vez aunque ya se revisó al guardar: el Worker solo pide a servicios conocidos.
  if (!esDireccionDeAvisos(destino.endpoint)) return 'muerta';
  try {
    const respuesta = await pedir(destino.endpoint, {
      method: 'POST',
      redirect: 'manual',
      signal: AbortSignal.timeout(parametros.ALERTAS_ESPERA_MS),
      headers: {
        Authorization: await firmar(destino.endpoint),
        'Content-Encoding': 'aes128gcm',
        'Content-Type': 'application/octet-stream',
        TTL: String(parametros.ALERTAS_TTL_S),
        // Uno sin entregar se cambia por el nuevo en lugar de juntarse.
        Topic: 'precios',
      },
      body: await cifrar(JSON.stringify(mensaje), destino),
    });
    await respuesta.body?.cancel();
    if (respuesta.ok) return 'enviado';
    if (respuesta.status === 404 || respuesta.status === 410) return 'muerta';
    return respuesta.status === 429 ? 'espera' : 'falla';
  } catch {
    return 'falla';
  }
}
