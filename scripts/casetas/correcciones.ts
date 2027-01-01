// Errores de la Red Nacional de Caminos 2026 que cambian una cifra. Con cada edición nueva se revisa si
// siguen ahí: un identificador que ya no exista no hace nada.

/** Casetas que no se cobran aunque la red las traiga. */
export const EXCLUIDAS = new Map(
  [300, 301, 302].map((id) => [
    id,
    // Su tarifa es de 2017. Las rutas que el INEGI sí contesta por ahí suman justo $57 menos.
    'La Joya, Guadalajara a Zapotlanejo: su cobro ya va en la plaza siguiente.',
  ]),
);

/**
 * Tramos de un sentido dibujados al revés: en sus dos puntas la carretera solo salía o solo llegaba, y
 * volteado quedan bien las dos. Sin esto la ruta da un rodeo en un sentido y no en el otro.
 */
export const INVERTIDOS = new Map([
  [309675, 'Mérida - Peto, en Dziuché: de Mérida a Chetumal daba 61 km de más.'],
  // Aquí solo una punta estaba mal. Se comprobó con el tiempo de regreso: 38 minutos contra 18 de ida.
  [2584658, 'Mérida - Felipe Carrillo Puerto, junto a Tekax.'],
  [463635, 'Jacona - Los Reyes - Peribán - Buenavista.'],
  [805365, 'A San Luis Río Colorado.'],
  [2479975, 'Villahermosa - Escopetazo.'],
  [5082222, 'Ciudad Victoria - Monterrey.'],
  [5841564, 'Carretera sin nombre en la red, cruces 152974 y 3012856.'],
  [6332610, 'Zitácuaro - Ciudad Altamirano.'],
  [6805620, 'Guadalajara - Entronque Jocotepec.'],
]);

/** Tramos de un sentido que en la red no tienen su cuerpo contrario: se recorren en los dos. */
export const DOBLES = new Map(
  [432108, 637903, 1205321, 774785].map((id) => [
    id,
    'Bulevar Universidad, Tecate: sin él, de Ensenada a Tecate se rodea por la autopista de cuota.',
  ]),
);
