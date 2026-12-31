// Detección de secretos para el freno de commit (tools/check-staged.mjs). El repositorio es
// público: ante la duda, se frena. La misma regla de nombres vive en .claude/hooks/proteger.py.

const CODIGO = /\.(ts|tsx|js|mjs|cjs|astro|md|mdx)$/i;
const PALABRA_DE_LLAVE = /(priv|private|privada|key|keys|llave|clave|secret)/i;

/** ¿El nombre del archivo dice que guarda secretos? */
export function esArchivoDeSecretos(ruta) {
  const r = ruta.replaceAll('\\', '/');
  if (/\.(example|ejemplo)$/i.test(r)) return false;
  if (/(^|\/)\.env(\..*)?$/i.test(r)) return true;
  if (/(^|\/)\.dev\.vars/i.test(r)) return true;
  if (/\.(pem|key|p12|pfx)$/i.test(r)) return true;
  const nombre = r.split('/').at(-1) ?? '';
  if (/(^|\/)vapid\//i.test(r) && !CODIGO.test(nombre)) return true;
  if (/vapid/i.test(nombre)) {
    // El código de push (vapid.ts) puede versionarse; un archivo de llaves, nunca.
    return !CODIGO.test(nombre) || PALABRA_DE_LLAVE.test(nombre);
  }
  return false;
}

const SECRETOS = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'llave privada'],
  [/\b(ghp|gho|ghs|github_pat)_[A-Za-z0-9_]{20,}/, 'token de GitHub'],
  [/\bAKIA[0-9A-Z]{16}\b/, 'llave de AWS'],
  [/\bsk-[A-Za-z0-9_-]{20,}/, 'llave de API'],
  [
    /(api[_-]?key|api[_-]?token|secret|password)\s*[:=]\s*['"][^'"\s]{16,}['"]/i,
    'credencial escrita',
  ],
  [/private_?key"?\s*[:=]\s*['"]?[A-Za-z0-9_-]{30,}/i, 'llave privada'],
  [/vapid_?private\w*\s*[:=]\s*['"]?[A-Za-z0-9_-]{30,}/i, 'llave privada VAPID'],
  // La parte privada de un par P-256 mide 43 caracteres en base64url; la pública, 87.
  [
    /(?<![\w-])(?=[\w-]*[A-Z])(?=[\w-]*[a-z])(?=[\w-]*\d)[\w-]{43}(?![\w-])/,
    'posible llave privada (43 caracteres)',
  ],
  [/CLOUDFLARE_API_TOKEN\s*[:=]\s*['"]?[A-Za-z0-9_-]{30,}/, 'token de Cloudflare'],
];

/** Si la línea parece traer un secreto, devuelve qué parece; si no, null. */
export function lineaConSecreto(linea) {
  for (const [patron, nombre] of SECRETOS) if (patron.test(linea)) return nombre;
  return null;
}
