// El permiso de ubicación vale para todo el dominio: quien lo dio en `/cerca/` lo tendría dado en
// cualquier página, también para un script de terceros. Aquí solo `/cerca/` puede pedirla (RN-06).
export function politicaPermisos(ruta: string): string {
  return `geolocation=(${ruta === '/cerca/' ? 'self' : ''}), camera=(), microphone=(), payment=()`;
}
