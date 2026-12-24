-- 0005 índices del sitio (T-013 bloque 1, ADR-14). Solo agrega.
-- La 0002 quitó los índices de estaciones porque nada los usaba; las páginas de datos sí. Sin
-- ellos una ficha leía unas 82,000 filas (spike T-009). Cada índice suma escrituras cuando cambia
-- una columna del `SET` de la ingesta o de la geografía; el volumen diario es bajo.

-- Ficha por el segmento de la URL tal cual (`pl-658-exp-es-2015`). No es UNIQUE: si la CNE repite
-- un permiso, la ingesta no debe romperse; la consulta elige la activa de menor place_id.
CREATE INDEX idx_estaciones_permiso_url ON estaciones (lower(replace(permiso, '/', '-')));

-- Lista, promedio y posición del municipio; promedio y municipios del estado.
CREATE INDEX idx_estaciones_municipio ON estaciones (cve_ent, cve_mun);

-- Cercanas: rango de latitud y filtro de longitud dentro del índice, con caja que crece
-- (`CERCANAS_CAJAS_KM` en config/parametros.json).
CREATE INDEX idx_estaciones_lat_lon ON estaciones (lat, lon);

-- Vista angosta para promedios, posición y conteos: sin el LEFT JOIN a direcciones de
-- estaciones_publicas, que SQLite no omite en consultas con agregación. Sin razón social (RN-03).
CREATE VIEW estaciones_ubicacion AS
SELECT place_id, permiso, lat, lon, cve_ent, cve_mun, baja
FROM estaciones;
