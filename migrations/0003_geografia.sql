-- 0003 geografía (T-008, RF-004, RF-005). Solo agrega: ninguna tabla ni columna existente cambia.
-- Catálogo de estados y municipios del Marco Geoestadístico del INEGI, la marca de capa cargada y
-- las coordenadas con que se asignó el municipio de cada estación. Lo llena scripts/geografia.

-- Los slugs son las URLs públicas: una vez guardados no cambian solos (un cambio deliberado escribe
-- su redirección). La razón social nunca entra aquí.
CREATE TABLE entidades (
  cve_ent TEXT PRIMARY KEY CHECK (length(cve_ent) = 2),
  nombre  TEXT NOT NULL,
  slug    TEXT NOT NULL UNIQUE CHECK (slug <> '')
) WITHOUT ROWID;

CREATE TABLE municipios (
  cvegeo  TEXT PRIMARY KEY,
  cve_ent TEXT NOT NULL REFERENCES entidades (cve_ent),
  cve_mun TEXT NOT NULL CHECK (length(cve_mun) = 3),
  nombre  TEXT NOT NULL,
  slug    TEXT NOT NULL CHECK (slug <> ''),
  UNIQUE (cve_ent, slug),
  CHECK (cvegeo = cve_ent || cve_mun)
) WITHOUT ROWID;

-- Una fila por capa cuyo catálogo ya se escribió. Va al final de la corrida: sin ella, la siguiente
-- no termina temprano y reanuda lo que un corte dejó a medias. Con ella, la siguiente termina
-- temprano solo si además no quedan estaciones pendientes.
CREATE TABLE capas_geo (
  marco      TEXT PRIMARY KEY,
  huella     TEXT    NOT NULL,                  -- SHA-256 de las huellas de los cuatro archivos
  entidades  INTEGER NOT NULL,
  municipios INTEGER NOT NULL,
  cargada_en TEXT    NOT NULL
) WITHOUT ROWID;

-- geo_lat, geo_lon y geo_marco son las coordenadas y el Marco con que se evaluó la estación; una
-- está pendiente si sus coordenadas actuales o el Marco vigente son otros. Si esas coordenadas no
-- sirven (nulas, (0, 0) o fuera de México), cve_ent, cve_mun y geo_distancia conservan lo de la
-- última evaluación con coordenadas útiles.
-- Sin índice nuevo: cada uno suma una fila escrita por estación (el de municipio llega en T-013).
ALTER TABLE estaciones ADD COLUMN geo_lat REAL;
ALTER TABLE estaciones ADD COLUMN geo_lon REAL;
ALTER TABLE estaciones ADD COLUMN geo_distancia REAL;   -- 0 dentro del polígono; metros si fue por cercanía
ALTER TABLE estaciones ADD COLUMN geo_marco TEXT;
