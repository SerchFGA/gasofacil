// Base64 para direcciones (RFC 4648 §5), sin relleno: así viajan las llaves de los avisos (T-015).

export function aBase64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
}

export function deBase64url(texto: string): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9_-]*$/.test(texto) || texto.length % 4 === 1) throw new Error('no es base64url');
  const binario = atob(texto.replaceAll('-', '+').replaceAll('_', '/'));
  return Uint8Array.from(binario, (c) => c.charCodeAt(0));
}
