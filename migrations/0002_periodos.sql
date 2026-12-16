-- 0002 periodos (T-007, RF-001, RF-002). Decisión de Sergio del 2026-12-16: historial por periodos.
-- Se aplica junto con 0001 sobre la D1 remota vacía, así que no borra datos reales; en una base
-- local con datos, cambios_precio se pierde y se recarga desde el crudo.

-- Ninguna consulta usa todavía estos índices y cada uno suma una fila escrita por estación.
-- Vuelven en la migración de T-008/T-012 que los necesite.
DROP INDEX idx_estaciones_permiso;
DROP INDEX idx_estaciones_municipio;

-- El historial pasa de «una fila por cambio» a periodos cerrados: [desde, hasta) con su precio.
-- El periodo abierto vive en precios_actuales; la serie es la unión de las dos tablas.
DROP TABLE cambios_precio;
CREATE TABLE periodos_precio (
  place_id INTEGER NOT NULL,
  producto TEXT    NOT NULL CHECK (producto IN ('regular', 'premium', 'diesel')),
  desde    TEXT    NOT NULL,                     -- fecha_cne en que empezó el precio
  hasta    TEXT    NOT NULL,                     -- fecha_cne en que dejó de valer (exclusiva)
  centavos INTEGER NOT NULL CHECK (centavos > 0),
  PRIMARY KEY (place_id, producto, desde),
  CHECK (hasta > desde)
) WITHOUT ROWID;

-- Precio anterior (para SALTO_BRUSCO sin releer el historial) y ausencia del producto.
ALTER TABLE precios_actuales ADD COLUMN centavos_anterior INTEGER;
ALTER TABLE precios_actuales ADD COLUMN ausente_desde TEXT;   -- fecha_cne en que dejó de venir

-- Control de la corrida: conteo de places, filas escritas en D1 y hora de carga (RNF-05).
ALTER TABLE ingestas ADD COLUMN ubicaciones INTEGER NOT NULL DEFAULT 0;
ALTER TABLE ingestas ADD COLUMN filas_escritas INTEGER NOT NULL DEFAULT 0;
ALTER TABLE ingestas ADD COLUMN cargada_en TEXT;
