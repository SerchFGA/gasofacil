// Los avisos de precio desde el teléfono (T-015, RF-011): activarlos, tener al día en el servidor
// qué se sigue y borrar todo al apagarlos. Nada sale de aquí si no se activaron.
// Por nombre: así al teléfono solo llegan estos dos y no el archivo completo.
import { ALERTAS_MAX_SEGUIDAS, VAPID_PUBLICA } from '../../../config/parametros.json';
import { leerFavoritos, LLAVE_FAVORITOS } from '../favoritos';
import { deBase64url } from './base64url';

/** La suscripción que el servidor tiene guardada. Si existe, los avisos están activos. */
export const LLAVE_ALERTAS = 'gasofacil:alertas';
/** Bajas que no se pudieron mandar: se repiten hasta que el servidor las reciba. */
const LLAVE_BAJAS = 'gasofacil:alertas-bajas';
const LLAVE_COMBUSTIBLE = 'gasofacil:combustible';
const ALCANCE = '/favoritos/';
const ESPERA_MS = 15_000;

interface Suscripcion {
  endpoint: string;
  keys: unknown;
}
export type Activacion = 'activos' | 'bloqueados' | 'falla';

function leer<T>(llave: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(llave) ?? 'null') as T | null;
  } catch {
    return null;
  }
}
function escribir(llave: string, valor: unknown): void {
  if (valor === null) localStorage.removeItem(llave);
  else localStorage.setItem(llave, JSON.stringify(valor));
}

export const activos = (): boolean => leer(LLAVE_ALERTAS) !== null;
export const hayBajasPendientes = (): boolean => (leer<unknown[]>(LLAVE_BAJAS) ?? []).length > 0;

let sinConfirmar = false;
/** El servidor no pudo confirmar la última puesta al día: puede que hoy no llegue ningún aviso. */
export const porConfirmar = (): boolean => activos() && sinConfirmar;

/** El navegador puede recibir avisos. En iPhone solo desde la app en la pantalla de inicio. */
export const puede = (): boolean =>
  'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

/** El código de la respuesta, o 0 si no se supo qué pasó. */
async function mandar(method: 'PUT' | 'DELETE', datos: object): Promise<number> {
  try {
    const r = await fetch('/api/alertas/', {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(datos),
      signal: AbortSignal.timeout(ESPERA_MS),
      // Termina aunque se cierre la página.
      keepalive: true,
    });
    return r.status;
  } catch {
    return 0;
  }
}

/** Lo que se sigue, en el orden en que se guardó. Null si no se pudo leer: entonces no se toca nada. */
function seguidas(): string[] | null {
  try {
    const texto = localStorage.getItem(LLAVE_FAVORITOS);
    const lista = leerFavoritos(texto);
    // Vacía de verdad y no ilegible: si algo hay y no se entendió, no se borra nada.
    if (lista.length === 0 && JSON.stringify(JSON.parse(texto ?? '[]')) !== '[]') return null;
    return lista.slice(0, ALERTAS_MAX_SEGUIDAS).map((f) => f.id);
  } catch {
    return null;
  }
}
function combustible(): string {
  const c = localStorage.getItem(LLAVE_COMBUSTIBLE);
  return c === 'premium' || c === 'diesel' ? c : 'regular';
}

const suscripcionActual = async (): Promise<PushSubscription | null> =>
  (await (await navigator.serviceWorker.getRegistration(ALCANCE))?.pushManager.getSubscription()) ??
  null;
const datosDe = (s: PushSubscription): Suscripcion => {
  const { endpoint, keys } = s.toJSON();
  return { endpoint: endpoint!, keys };
};

/** Un trabajo a la vez, y cada uno lee lo último: tocar rápido no deja una lista vieja al final. */
let turno: Promise<unknown> = Promise.resolve();
function enTurno<T>(trabajo: () => Promise<T>): Promise<T> {
  const este = turno.then(trabajo, trabajo);
  turno = este.catch(() => undefined);
  return este;
}

function dejarPendiente(s: Suscripcion): void {
  const lista = leer<Suscripcion[]>(LLAVE_BAJAS) ?? [];
  escribir(LLAVE_BAJAS, [...lista.filter((b) => b.endpoint !== s.endpoint), s]);
}

async function mandarBajas(): Promise<void> {
  for (const s of leer<Suscripcion[]>(LLAVE_BAJAS) ?? []) {
    // Un 400 es definitivo: esos datos nunca pudieron guardarse.
    if (![204, 400].includes(await mandar('DELETE', s))) continue;
    const quedan = (leer<Suscripcion[]>(LLAVE_BAJAS) ?? []).filter(
      (b) => b.endpoint !== s.endpoint,
    );
    escribir(LLAVE_BAJAS, quedan.length ? quedan : null);
  }
}

async function apagar(): Promise<void> {
  const guardada = leer<Suscripcion>(LLAVE_ALERTAS);
  if (guardada) dejarPendiente(guardada);
  escribir(LLAVE_ALERTAS, null);
  await mandarBajas();
  try {
    await (await suscripcionActual())?.unsubscribe();
  } catch {
    // El servidor ya no la tiene, o la borra cuando vuelva la conexión.
  }
}
export const desactivar = (): Promise<void> => enTurno(apagar);

/** Pide permiso y suscribe. Se llama solo cuando alguien toca el interruptor. */
export async function activar(): Promise<Activacion> {
  // Antes que nada: el navegador solo deja preguntar justo después del toque.
  const permiso = await Notification.requestPermission();
  if (permiso !== 'granted') return permiso === 'denied' ? 'bloqueados' : 'falla';
  return enTurno(async () => {
    let suscripcion: PushSubscription | null = null;
    let sinRespuesta: Suscripcion | null = null;
    try {
      suscripcion = await suscribir();
      const lista = seguidas();
      if (lista?.length) {
        await mandarBajas();
        const datos = datosDe(suscripcion);
        // Se anota antes: si la respuesta se pierde, apagarlos sabe qué borrar.
        escribir(LLAVE_ALERTAS, datos);
        const r = await mandar('PUT', { ...datos, producto: combustible(), seguidas: lista });
        if (r === 201 || r === 204) return 'activos';
        if (r === 0) sinRespuesta = datos;
      }
    } catch {
      // Sin almacenamiento, sin red o el navegador no pudo suscribirse.
    }
    try {
      await apagar();
      await suscripcion?.unsubscribe();
      // El alta pudo llegar después que la baja: se repite en la próxima visita.
      if (sinRespuesta) dejarPendiente(sinRespuesta);
    } catch {
      // Ya se dice que no se pudo.
    }
    return 'falla';
  });
}

async function suscribir(): Promise<PushSubscription> {
  await navigator.serviceWorker.register('/favoritos/sw.js');
  // `ready` no avisa si la instalación falla: sin plazo se quedaría esperando.
  const registro = await Promise.race([
    navigator.serviceWorker.ready,
    new Promise<never>((_, no) => setTimeout(() => no(new Error('sin service worker')), ESPERA_MS)),
  ]);
  const opciones = {
    userVisibleOnly: true,
    applicationServerKey: deBase64url(VAPID_PUBLICA),
  };
  try {
    return await registro.pushManager.subscribe(opciones);
  } catch (e) {
    // Una suscripción hecha con otra llave estorba: se quita y se intenta una vez más.
    const vieja = await registro.pushManager.getSubscription();
    if (!vieja) throw e;
    await vieja.unsubscribe();
    return registro.pushManager.subscribe(opciones);
  }
}

/** Pone al día el servidor: qué se sigue, con qué combustible, y las bajas que quedaron pendientes. */
export const sincronizar = (): Promise<void> =>
  enTurno(async () => {
    try {
      await mandarBajas();
      const guardada = leer<Suscripcion>(LLAVE_ALERTAS);
      if (!guardada || !puede()) return;
      const lista = seguidas();
      if (lista === null) return;
      const actual = await suscripcionActual();
      if (lista.length === 0 || !actual || Notification.permission !== 'granted')
        return await apagar();
      const datos = datosDe(actual);
      if (datos.endpoint !== guardada.endpoint) {
        // El navegador cambió de dirección: la vieja se borra, no se queda guardada.
        dejarPendiente(guardada);
        escribir(LLAVE_ALERTAS, datos);
        await mandarBajas();
      }
      const r = await mandar('PUT', { ...datos, producto: combustible(), seguidas: lista });
      // Ninguna de las guardadas existe ya: no hay de qué avisar.
      if (r === 400) return await apagar();
      // Un 5xx puede ser pasajero (el servicio de avisos tardó, tope del día): no se apagan solos, se
      // dice y se intenta en la próxima visita. Sin respuesta es lo normal al no haber conexión.
      sinConfirmar = r >= 500;
    } catch {
      // Se intenta otra vez en la próxima visita.
    }
  });
