-- 0004 directorio (T-008 PR B, RF-004, RN-03, RN-05). Solo agrega: ninguna tabla ni columna
-- existente cambia. Dirección de cada estación desde un extracto del DENUE del INEGI (sin razón
-- social, nombre del establecimiento ni datos de contacto). Lo llena scripts/directorio.

-- Una fila por estación evaluada, tenga o no dirección: así una estación sin unidad del DENUE no se
-- reevalúa cada día. edicion, eval_lat, eval_lon, eval_baja y eval_mun son la edición del DENUE y el
-- estado de la estación con que se evaluó; si alguno cambia, la estación está pendiente. distancia
-- nula: sin unidad del DENUE a la distancia tolerada. Una baja pierde la dirección. Coordenadas que
-- no sirven (nulas, (0, 0) o fuera de México) conservan la dirección de la última evaluación si es
-- de la misma edición.
-- Sin índices extra: cada uno sumaría una fila escrita por estación.
CREATE TABLE direcciones (
  place_id   INTEGER PRIMARY KEY REFERENCES estaciones (place_id),
  edicion    TEXT    NOT NULL,
  eval_lat   REAL,
  eval_lon   REAL,
  eval_baja  INTEGER NOT NULL CHECK (eval_baja IN (0, 1)),
  eval_mun   TEXT,                                  -- cve_ent || cve_mun con que se evaluó
  distancia  REAL,                                  -- metros a la unidad del DENUE
  tipo_vial  TEXT,
  calle      TEXT,
  numero     TEXT,
  tipo_asent TEXT,
  colonia    TEXT,
  cp         TEXT CHECK (cp IS NULL OR (length(cp) = 5 AND cp NOT GLOB '*[^0-9]*'))
) WITHOUT ROWID;

-- Lo único que puede leer el sitio (src/): estaciones sin razón social (RN-03) y con su dirección.
-- nombre_mostrado de 0001 queda sin uso: el nombre se calcula al leer (src/lib/datos/nombre.ts).
CREATE VIEW estaciones_publicas AS
SELECT e.place_id, e.permiso, e.marca_id, e.lat, e.lon, e.cve_ent, e.cve_mun, e.slug,
       e.banderas, e.alta, e.actualizada, e.baja,
       d.tipo_vial, d.calle, d.numero, d.tipo_asent, d.colonia, d.cp,
       d.distancia AS dir_distancia, d.edicion AS dir_edicion
FROM estaciones e LEFT JOIN direcciones d ON d.place_id = e.place_id;
