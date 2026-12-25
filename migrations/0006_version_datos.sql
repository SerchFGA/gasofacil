-- T-013 bloque 2 (ADR-15): versión de los datos para purgar la caché de las páginas.
-- `publicada` la mueve el último paso de la ingesta diaria cuando escribió algo; `purgada` la
-- guarda el cron del Worker después de purgar la etiqueta `datos` con éxito. Si difieren, el cron
-- purga. Solo agrega: una tabla de dos filas, sin índices nuevos.
CREATE TABLE version_datos (
  clave       TEXT PRIMARY KEY CHECK (clave IN ('publicada', 'purgada')),
  valor       TEXT NOT NULL,
  actualizada TEXT NOT NULL                     -- UTC, ISO 8601
) WITHOUT ROWID;

-- Las dos iguales: desplegar no purga nada hasta que la ingesta publique.
INSERT INTO version_datos (clave, valor, actualizada) VALUES
  ('publicada', 'inicial', '2026-12-24T00:00:00Z'),
  ('purgada', 'inicial', '2026-12-24T00:00:00Z');
