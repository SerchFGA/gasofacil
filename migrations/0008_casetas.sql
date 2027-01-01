-- 0008 casetas (T-019, RF-019). Solo agrega dos tablas. Sin datos personales: no dice quién preguntó.
-- Lo último que respondió la API de Ruteo del INEGI por par de ciudades, y cuándo falló.
CREATE TABLE rutas_casetas (
  origen     TEXT    NOT NULL,                   -- slug de src/lib/casetas/ciudades.json
  destino    TEXT    NOT NULL,
  metros     INTEGER CHECK (metros > 0),
  centavos   INTEGER CHECK (centavos >= 0),      -- 0: la ruta no pasa por casetas
  aviso      TEXT,                               -- `advertencia` del INEGI
  consultada TEXT,                               -- UTC; nula si nunca ha salido bien
  fallo      TEXT,                               -- UTC de la última falla desde que salió bien
  PRIMARY KEY (origen, destino),
  CHECK ((consultada IS NULL) = (metros IS NULL) AND (consultada IS NULL) = (centavos IS NULL))
) WITHOUT ROWID;

-- Cuántas rutas se pidieron al INEGI en el día: freno contra abuso.
CREATE TABLE consultas_casetas (
  dia       TEXT    PRIMARY KEY,                 -- UTC
  consultas INTEGER NOT NULL
) WITHOUT ROWID;
