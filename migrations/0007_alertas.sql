-- 0007 alertas (T-015, RF-011). Solo agrega: tres tablas nuevas y dos índices.
-- Datos personales: la dirección de avisos identifica un navegador y las seguidas dicen por dónde
-- anda su dueño. No se guarda nombre, correo, IP, ubicación ni navegador. Se borran con la baja, con
-- el 404 o 410 del servicio de avisos o tras ALERTAS_CADUCIDAD_DIAS sin un aviso.
CREATE TABLE suscripciones_push (
  id       TEXT    PRIMARY KEY CHECK (length(id) = 64), -- SHA-256 de la dirección
  endpoint TEXT    NOT NULL,
  p256dh   TEXT    NOT NULL,
  auth     TEXT    NOT NULL,                     -- también es la credencial para cambiar y borrar
  producto TEXT    NOT NULL CHECK (producto IN ('regular', 'premium', 'diesel')),
  avisada  TEXT    NOT NULL,                     -- fecha_cne del último aviso; al alta, la vigente
  carga    TEXT    NOT NULL,                     -- `ingestas.cargada_en` ya revisado
  intentos INTEGER NOT NULL DEFAULT 0
) WITHOUT ROWID;
-- El cron busca las que no han visto la última carga.
CREATE INDEX idx_suscripciones_carga ON suscripciones_push (carga, id);
-- El plazo de ALERTAS_CADUCIDAD_DIAS se revisa en cada corrida.
CREATE INDEX idx_suscripciones_avisada ON suscripciones_push (avisada);

CREATE TABLE seguidas_push (
  suscripcion TEXT    NOT NULL REFERENCES suscripciones_push (id) ON DELETE CASCADE,
  place_id    INTEGER NOT NULL,
  PRIMARY KEY (suscripcion, place_id)
) WITHOUT ROWID;

-- Cuántas altas se intentaron en el día, sin decir de quién: freno contra abuso.
CREATE TABLE altas_push (
  dia   TEXT    PRIMARY KEY,                     -- UTC
  altas INTEGER NOT NULL
) WITHOUT ROWID;
