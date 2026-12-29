// Leer y escribir los favoritos en el teléfono.
import { leerFavoritos, LLAVE_FAVORITOS, type Favorito } from '../favoritos';

export function guardados(): Favorito[] {
  try {
    return leerFavoritos(localStorage.getItem(LLAVE_FAVORITOS));
  } catch {
    return []; // Navegación privada sin almacenamiento.
  }
}

/** Falso si el teléfono no dejó guardar: quien llama lo dice en pantalla. */
export function escribir(favoritos: Favorito[]): boolean {
  try {
    localStorage.setItem(LLAVE_FAVORITOS, JSON.stringify(favoritos));
    return true;
  } catch {
    return false;
  }
}
