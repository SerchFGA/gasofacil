// El permiso de ubicación vale para todo el dominio: quien lo dio en `/cerca/` lo tendría dado en
// cualquier página, también para un script de terceros. Aquí solo `/cerca/` puede pedirla (RN-06).
export function politicaPermisos(ruta: string): string {
  return `geolocation=(${ruta === '/cerca/' ? 'self' : ''}), camera=(), microphone=(), payment=()`;
}

/** Cabeceras de toda respuesta del Worker. Sin indexar, `noindex` también en lo que no es HTML. */
export function cabecerasDe(ruta: string, indexable: boolean): Record<string, string> {
  return {
    ...(indexable ? {} : { 'X-Robots-Tag': 'noindex' }),
    'Permissions-Policy': politicaPermisos(ruta),
    'Content-Security-Policy': "frame-ancestors 'none'",
    'X-Content-Type-Options': 'nosniff',
  };
}
