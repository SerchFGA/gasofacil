// Deja lista «Mis gasolineras» para abrir sin internet (RF-014). Se llama solo cuando hay algo
// guardado: a quien nunca ha guardado una no se le instala nada.
export function prepararSinConexion(): void {
  if (!('serviceWorker' in navigator)) return;
  // Si falla (modo privado, sin red), la página funciona igual y se intenta en la próxima visita.
  navigator.serviceWorker.register('/favoritos/sw.js').catch(() => undefined);
}
