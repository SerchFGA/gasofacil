-- 0001 inicial: esquema de datos de gasofacil.mx (T-004, RF-001, RF-002).
-- Precios en centavos enteros de MXN. Tiempos en UTC (ISO 8601); fecha_cne en America/Mexico_City.
-- Una migración aplicada no se edita: los cambios van en una nueva.

CREATE TABLE marcas (
  id     INTEGER PRIMARY KEY,
  nombre TEXT NOT NULL UNIQUE,
  slug   TEXT NOT NULL UNIQUE
);

CREATE TABLE estaciones (
  place_id        INTEGER PRIMARY KEY,           -- id del archivo de la CNE
  permiso         TEXT    NOT NULL,              -- cre_id
  razon_social    TEXT    NOT NULL,              -- puede ser persona física: no se muestra (RN-03)
  nombre_mostrado TEXT,                          -- sin él la ficha no se indexa (RN-05)
  marca_id        INTEGER REFERENCES marcas (id),
  lat             REAL,
  lon             REAL,
  cve_ent         TEXT,                          -- clave INEGI del estado (T-008)
  cve_mun         TEXT,                          -- clave INEGI del municipio (T-008)
  slug            TEXT,
  banderas        TEXT    NOT NULL DEFAULT '',   -- banderas de estación, separadas por coma
  alta            TEXT    NOT NULL,
  actualizada     TEXT    NOT NULL,
  baja            TEXT
);
CREATE INDEX idx_estaciones_permiso ON estaciones (permiso);
CREATE INDEX idx_estaciones_municipio ON estaciones (cve_ent, cve_mun);

-- Precio vigente por estación y producto. Solo se escribe cuando cambia.
CREATE TABLE precios_actuales (
  place_id INTEGER NOT NULL,
  producto TEXT    NOT NULL CHECK (producto IN ('regular', 'premium', 'diesel')),
  centavos INTEGER NOT NULL CHECK (centavos > 0),
  desde    TEXT    NOT NULL,                     -- fecha_cne en que empezó este precio
  banderas TEXT    NOT NULL DEFAULT '',
  PRIMARY KEY (place_id, producto)
) WITHOUT ROWID;

-- Historial: una fila por cambio de precio (solo inserciones).
CREATE TABLE cambios_precio (
  place_id  INTEGER NOT NULL,
  producto  TEXT    NOT NULL CHECK (producto IN ('regular', 'premium', 'diesel')),
  fecha_cne TEXT    NOT NULL,
  centavos  INTEGER NOT NULL CHECK (centavos > 0),
  PRIMARY KEY (place_id, producto, fecha_cne)
) WITHOUT ROWID;

-- Agregados por ámbito para estados, municipios y marcas (se llenan en T-013).
CREATE TABLE agregados_diarios (
  ambito    TEXT    NOT NULL CHECK (ambito IN ('pais', 'estado', 'municipio', 'marca')),
  clave     TEXT    NOT NULL,
  producto  TEXT    NOT NULL CHECK (producto IN ('regular', 'premium', 'diesel')),
  fecha_cne TEXT    NOT NULL,
  minimo    INTEGER,
  mediana   INTEGER,
  promedio  INTEGER,
  n         INTEGER NOT NULL,
  PRIMARY KEY (ambito, clave, producto, fecha_cne)
) WITHOUT ROWID;

-- Una fila por día cargado. fecha_cne única: correr dos veces no escribe nada.
CREATE TABLE ingestas (
  fecha_cne          TEXT    PRIMARY KEY,
  sha256_precios     TEXT    NOT NULL,
  sha256_ubicaciones TEXT    NOT NULL,
  estado             TEXT    NOT NULL,
  estaciones         INTEGER NOT NULL,
  precios            INTEGER NOT NULL,
  cambios            INTEGER NOT NULL,
  en_cuarentena      INTEGER NOT NULL,
  creada             TEXT    NOT NULL
);

-- Precios que no se publican (conflicto de valores o texto inválido).
CREATE TABLE cuarentena (
  place_id  INTEGER NOT NULL,
  producto  TEXT    NOT NULL,
  fecha_cne TEXT    NOT NULL,
  motivo    TEXT    NOT NULL,
  valores   TEXT    NOT NULL,
  PRIMARY KEY (place_id, producto, fecha_cne)
) WITHOUT ROWID;

-- URLs viejas que deben responder 301 (permisos retirados, slugs cambiados).
CREATE TABLE redirecciones (
  desde  TEXT PRIMARY KEY,
  hacia  TEXT NOT NULL,
  creada TEXT NOT NULL
);
