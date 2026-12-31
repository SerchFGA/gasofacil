-- Semilla de e2e y Lighthouse (T-013). Estaciones, razones sociales y direcciones inventadas.
-- La genera a mano quien la cambie; no sale de datos reales (CLAUDE.md, «Lo que nunca se hace»).
INSERT INTO entidades (cve_ent, nombre, slug) VALUES ('02', 'Baja California', 'baja-california'), ('14', 'Jalisco', 'jalisco');
INSERT INTO municipios (cvegeo, cve_ent, cve_mun, nombre, slug) VALUES ('02004', '02', '004', 'Tijuana', 'tijuana'), ('02003', '02', '003', 'Tecate', 'tecate'), ('14039', '14', '039', 'Guadalajara', 'guadalajara');
INSERT INTO estaciones (place_id, permiso, razon_social, lat, lon, cve_ent, cve_mun, banderas, alta, actualizada) VALUES (1, 'PL/9001/EXP/ES/2016', 'Combustibles Inventados 1 SA de CV', 32.504, -117.023, '02', '004', '', '2026-12-15', '2026-12-23');
INSERT INTO direcciones (place_id, edicion, eval_baja, tipo_vial, calle, numero, tipo_asent, colonia, cp, distancia) VALUES (1, 'denue-2026-05-v4', 0, 'AVENIDA', 'JUAREZ', '107', 'COLONIA', 'CENTRO', '22000', 12);
INSERT INTO precios_actuales (place_id, producto, centavos, desde, banderas) VALUES (1, 'regular', 2309, '2026-12-20', '');
INSERT INTO precios_actuales (place_id, producto, centavos, desde, banderas) VALUES (1, 'premium', 2508, '2026-12-20', '');
INSERT INTO precios_actuales (place_id, producto, centavos, desde, banderas) VALUES (1, 'diesel', 2586, '2026-12-20', '');
INSERT INTO estaciones (place_id, permiso, razon_social, lat, lon, cve_ent, cve_mun, banderas, alta, actualizada) VALUES (2, 'PL/9002/EXP/ES/2016', 'Combustibles Inventados 2 SA de CV', 32.508, -117.026, '02', '004', '', '2026-12-15', '2026-12-23');
INSERT INTO direcciones (place_id, edicion, eval_baja, tipo_vial, calle, numero, tipo_asent, colonia, cp, distancia) VALUES (2, 'denue-2026-05-v4', 0, 'AVENIDA', 'REVOLUCION', '114', 'COLONIA', 'CENTRO', '22000', 12);
INSERT INTO precios_actuales (place_id, producto, centavos, desde, banderas) VALUES (2, 'regular', 2318, '2026-12-20', '');
INSERT INTO precios_actuales (place_id, producto, centavos, desde, banderas) VALUES (2, 'premium', 2516, '2026-12-20', '');
INSERT INTO precios_actuales (place_id, producto, centavos, desde, banderas) VALUES (2, 'diesel', 2592, '2026-12-20', '');
INSERT INTO estaciones (place_id, permiso, razon_social, lat, lon, cve_ent, cve_mun, banderas, alta, actualizada) VALUES (3, 'PL/9003/EXP/ES/2016', 'Combustibles Inventados 3 SA de CV', 32.512, -117.029, '02', '004', '', '2026-12-15', '2026-12-23');
INSERT INTO direcciones (place_id, edicion, eval_baja, tipo_vial, calle, numero, tipo_asent, colonia, cp, distancia) VALUES (3, 'denue-2026-05-v4', 0, 'BOULEVARD', 'DE LAS AMERICAS', '121', 'COLONIA', 'CENTRO', '22000', 12);
INSERT INTO precios_actuales (place_id, producto, centavos, desde, banderas) VALUES (3, 'regular', 2327, '2026-12-20', '');
INSERT INTO precios_actuales (place_id, producto, centavos, desde, banderas) VALUES (3, 'premium', 2524, '2026-12-20', '');
INSERT INTO precios_actuales (place_id, producto, centavos, desde, banderas) VALUES (3, 'diesel', 2598, '2026-12-20', '');
INSERT INTO estaciones (place_id, permiso, razon_social, lat, lon, cve_ent, cve_mun, banderas, alta, actualizada) VALUES (4, 'PL/9004/EXP/ES/2016', 'Combustibles Inventados 4 SA de CV', 32.516, -117.032, '02', '004', '', '2026-12-15', '2026-12-23');
INSERT INTO direcciones (place_id, edicion, eval_baja, tipo_vial, calle, numero, tipo_asent, colonia, cp, distancia) VALUES (4, 'denue-2026-05-v4', 0, 'AVENIDA', 'INDEPENDENCIA', '128', 'COLONIA', 'CENTRO', '22000', 12);
INSERT INTO precios_actuales (place_id, producto, centavos, desde, banderas) VALUES (4, 'regular', 2336, '2026-12-20', '');
INSERT INTO precios_actuales (place_id, producto, centavos, desde, banderas) VALUES (4, 'premium', 2532, '2026-12-20', '');
INSERT INTO precios_actuales (place_id, producto, centavos, desde, banderas) VALUES (4, 'diesel', 2604, '2026-12-20', '');
INSERT INTO estaciones (place_id, permiso, razon_social, lat, lon, cve_ent, cve_mun, banderas, alta, actualizada) VALUES (5, 'PL/9005/EXP/ES/2016', 'Combustibles Inventados 5 SA de CV', 32.52, -117.035, '02', '004', '', '2026-12-15', '2026-12-23');
INSERT INTO direcciones (place_id, edicion, eval_baja, tipo_vial, calle, numero, tipo_asent, colonia, cp, distancia) VALUES (5, 'denue-2026-05-v4', 0, 'AVENIDA', 'LAZARO CARDENAS', '135', 'COLONIA', 'CENTRO', '22000', 12);
INSERT INTO precios_actuales (place_id, producto, centavos, desde, banderas) VALUES (5, 'regular', 2345, '2026-12-20', '');
INSERT INTO precios_actuales (place_id, producto, centavos, desde, banderas) VALUES (5, 'premium', 2540, '2026-12-20', '');
INSERT INTO precios_actuales (place_id, producto, centavos, desde, banderas) VALUES (5, 'diesel', 2610, '2026-12-20', '');
INSERT INTO estaciones (place_id, permiso, razon_social, lat, lon, cve_ent, cve_mun, banderas, alta, actualizada) VALUES (6, 'PL/9006/EXP/ES/2016', 'Combustibles Inventados 6 SA de CV', 32.524, -117.038, '02', '004', '', '2026-12-15', '2026-12-23');
INSERT INTO direcciones (place_id, edicion, eval_baja, tipo_vial, calle, numero, tipo_asent, colonia, cp, distancia) VALUES (6, 'denue-2026-05-v4', 0, 'BOULEVARD', 'DIAZ ORDAZ', '142', 'COLONIA', 'CENTRO', '22000', 12);
INSERT INTO precios_actuales (place_id, producto, centavos, desde, banderas) VALUES (6, 'regular', 2354, '2026-12-20', 'SALTO_BRUSCO');
INSERT INTO precios_actuales (place_id, producto, centavos, desde, banderas) VALUES (6, 'premium', 2548, '2026-12-20', '');
INSERT INTO precios_actuales (place_id, producto, centavos, desde, banderas) VALUES (6, 'diesel', 2616, '2026-12-20', '');
INSERT INTO estaciones (place_id, permiso, razon_social, lat, lon, cve_ent, cve_mun, banderas, alta, actualizada) VALUES (7, 'PL/9007/EXP/ES/2016', 'Combustibles Inventados 7 SA de CV', 32.528, -117.041, '02', '004', '', '2026-12-15', '2026-12-23');
INSERT INTO direcciones (place_id, edicion, eval_baja, tipo_vial, calle, numero, tipo_asent, colonia, cp, distancia) VALUES (7, 'denue-2026-05-v4', 0, 'AVENIDA', 'INSURGENTES', '149', 'COLONIA', 'CENTRO', '22000', 12);
INSERT INTO precios_actuales (place_id, producto, centavos, desde, banderas) VALUES (7, 'regular', 2363, '2026-12-20', '');
INSERT INTO precios_actuales (place_id, producto, centavos, desde, banderas) VALUES (7, 'premium', 2556, '2026-12-20', '');
INSERT INTO precios_actuales (place_id, producto, centavos, desde, banderas) VALUES (7, 'diesel', 2622, '2026-12-20', '');
INSERT INTO estaciones (place_id, permiso, razon_social, lat, lon, cve_ent, cve_mun, banderas, alta, actualizada) VALUES (8, 'PL/9008/EXP/ES/2016', 'Combustibles Inventados 8 SA de CV', 32.532, -117.044, '02', '004', '', '2026-12-15', '2026-12-23');
INSERT INTO direcciones (place_id, edicion, eval_baja, tipo_vial, calle, numero, tipo_asent, colonia, cp, distancia) VALUES (8, 'denue-2026-05-v4', 0, 'AVENIDA', 'AGUA CALIENTE', '156', 'COLONIA', 'CENTRO', '22000', 12);
INSERT INTO precios_actuales (place_id, producto, centavos, desde, banderas) VALUES (8, 'regular', 2372, '2026-12-20', '');
INSERT INTO precios_actuales (place_id, producto, centavos, desde, banderas) VALUES (8, 'premium', 2564, '2026-12-20', '');
INSERT INTO precios_actuales (place_id, producto, centavos, desde, banderas) VALUES (8, 'diesel', 2628, '2026-12-20', '');
INSERT INTO estaciones (place_id, permiso, razon_social, lat, lon, cve_ent, cve_mun, banderas, alta, actualizada) VALUES (9, 'CNE/PL/486/EXP/ES/2025', 'Combustibles Inventados 9 SA de CV', 32.536, -117.047, '02', '004', '', '2026-12-15', '2026-12-23');
INSERT INTO direcciones (place_id, edicion, eval_baja, tipo_vial, calle, numero, tipo_asent, colonia, cp, distancia) VALUES (9, 'denue-2026-05-v4', 0, 'BOULEVARD', 'DE LOS HEROES', '163', 'COLONIA', 'CENTRO', '22000', 12);
INSERT INTO precios_actuales (place_id, producto, centavos, desde, banderas) VALUES (9, 'regular', 2381, '2026-12-20', 'SALTO_BRUSCO');
INSERT INTO precios_actuales (place_id, producto, centavos, desde, banderas) VALUES (9, 'premium', 2572, '2026-12-20', '');
INSERT INTO precios_actuales (place_id, producto, centavos, desde, banderas) VALUES (9, 'diesel', 2634, '2026-12-20', '');
INSERT INTO estaciones (place_id, permiso, razon_social, lat, lon, cve_ent, cve_mun, banderas, alta, actualizada) VALUES (10, 'PL/9010/EXP/ES/2016', 'Combustibles Inventados 10 SA de CV', 32.54, -117.05, '02', '004', '', '2026-12-15', '2026-12-23');
INSERT INTO direcciones (place_id, edicion, eval_baja, tipo_vial, calle, numero, tipo_asent, colonia, cp, distancia) VALUES (10, 'denue-2026-05-v4', 0, 'AVENIDA', 'MIGUEL HIDALGO', '170', 'COLONIA', 'CENTRO', '22000', 12);
INSERT INTO precios_actuales (place_id, producto, centavos, desde, banderas) VALUES (10, 'regular', 2390, '2026-12-20', '');
INSERT INTO precios_actuales (place_id, producto, centavos, desde, banderas) VALUES (10, 'premium', 2580, '2026-12-20', '');
INSERT INTO precios_actuales (place_id, producto, centavos, desde, banderas) VALUES (10, 'diesel', 2640, '2026-12-20', '');
INSERT INTO estaciones (place_id, permiso, razon_social, lat, lon, cve_ent, cve_mun, banderas, alta, actualizada) VALUES (11, 'PL/9011/EXP/ES/2016', 'Combustibles Inventados 11 SA de CV', 32.57, -116.62, '02', '003', '', '2026-12-15', '2026-12-23');
INSERT INTO direcciones (place_id, edicion, eval_baja, tipo_vial, calle, numero, tipo_asent, colonia, cp, distancia) VALUES (11, 'denue-2026-05-v4', 0, 'CALLE', 'BENITO JUAREZ', '45', 'COLONIA', 'CENTRO', '21400', 12);
INSERT INTO precios_actuales (place_id, producto, centavos, desde, banderas) VALUES (11, 'regular', 2410, '2026-12-20', '');
INSERT INTO precios_actuales (place_id, producto, centavos, desde, banderas) VALUES (11, 'premium', 2620, '2026-12-20', '');
INSERT INTO estaciones (place_id, permiso, razon_social, lat, lon, cve_ent, cve_mun, banderas, alta, actualizada) VALUES (12, 'PL/9012/EXP/ES/2016', 'Combustibles Inventados 12 SA de CV', 32.575, -116.63, '02', '003', '', '2026-12-15', '2026-12-23');
INSERT INTO direcciones (place_id, edicion, eval_baja, tipo_vial, calle, numero, tipo_asent, colonia, cp, distancia) VALUES (12, 'denue-2026-05-v4', 0, NULL, NULL, NULL, NULL, NULL, NULL, NULL);
INSERT INTO precios_actuales (place_id, producto, centavos, desde, banderas) VALUES (12, 'regular', 2390, '2026-12-20', 'SALTO_BRUSCO');
INSERT INTO precios_actuales (place_id, producto, centavos, desde, banderas) VALUES (12, 'diesel', 2650, '2026-12-20', '');
INSERT INTO estaciones (place_id, permiso, razon_social, lat, lon, cve_ent, cve_mun, banderas, alta, actualizada) VALUES (13, 'PL/9013/EXP/ES/2016', 'Combustibles Inventados 13 SA de CV', 20.66962, -103.363, '14', '039', '', '2026-12-15', '2026-12-23');
INSERT INTO direcciones (place_id, edicion, eval_baja, tipo_vial, calle, numero, tipo_asent, colonia, cp, distancia) VALUES (13, 'denue-2026-05-v4', 0, 'AVENIDA', 'VALLARTA', '2000', 'FRACCIONAMIENTO', 'ARCOS', '44130', 12);
INSERT INTO precios_actuales (place_id, producto, centavos, desde, banderas) VALUES (13, 'regular', 2350, '2026-12-20', 'SALTO_BRUSCO');
INSERT INTO precios_actuales (place_id, producto, centavos, desde, banderas) VALUES (13, 'premium', 2560, '2026-12-20', '');
INSERT INTO precios_actuales (place_id, producto, centavos, desde, banderas) VALUES (13, 'diesel', 2610, '2026-12-20', '');
INSERT INTO estaciones (place_id, permiso, razon_social, lat, lon, cve_ent, cve_mun, banderas, alta, actualizada) VALUES (14, 'PL/9014/EXP/ES/2016', 'Combustibles Inventados 14 SA de CV', 32.6, -116.9, '02', NULL, '', '2026-12-15', '2026-12-23');
INSERT INTO direcciones (place_id, edicion, eval_baja, tipo_vial, calle, numero, tipo_asent, colonia, cp, distancia) VALUES (14, 'denue-2026-05-v4', 0, NULL, NULL, NULL, NULL, NULL, NULL, NULL);
INSERT INTO precios_actuales (place_id, producto, centavos, desde, banderas) VALUES (14, 'regular', 2380, '2026-12-20', '');
INSERT INTO estaciones (place_id, permiso, razon_social, lat, lon, cve_ent, cve_mun, banderas, alta, actualizada) VALUES (15, 'PL/9015/EXP/ES/2016', 'Combustibles Inventados 15 SA de CV', 32.53, -117.05, '02', '004', '', '2026-12-15', '2026-12-23');
INSERT INTO direcciones (place_id, edicion, eval_baja, tipo_vial, calle, numero, tipo_asent, colonia, cp, distancia) VALUES (15, 'denue-2026-05-v4', 0, 'CALLE', 'CONSTITUCION', '8', 'COLONIA', 'ZONA CENTRO', '22000', 12);
INSERT INTO precios_actuales (place_id, producto, centavos, desde, banderas) VALUES (15, 'regular', 1, '2026-12-20', 'FUERA_DE_RANGO');
INSERT INTO precios_actuales (place_id, producto, centavos, desde, banderas) VALUES (15, 'premium', 2540, '2026-12-20', '');
INSERT INTO precios_actuales (place_id, producto, centavos, desde, banderas) VALUES (15, 'diesel', 2600, '2026-12-20', '');
INSERT INTO estaciones (place_id, permiso, razon_social, lat, lon, cve_ent, cve_mun, banderas, alta, actualizada, baja) VALUES (16, 'PL/9016/EXP/ES/2016', 'Combustibles Inventados 16 SA de CV', 32.55, -117.06, '02', '004', '', '2026-12-15', '2026-12-20', '2026-12-20');
INSERT INTO estaciones (place_id, permiso, razon_social, lat, lon, cve_ent, cve_mun, banderas, alta, actualizada) VALUES (17, 'PL/9017/EXP/ES/2016', 'Combustibles Inventados 17 SA de CV', 32.572, -116.625, '02', '003', 'PREMIUM_MENOR_REGULAR', '2026-12-15', '2026-12-23');
INSERT INTO direcciones (place_id, edicion, eval_baja, tipo_vial, calle, numero, tipo_asent, colonia, cp, distancia) VALUES (17, 'denue-2026-05-v4', 0, 'CALLE', 'HIDALGO', '12', 'COLONIA', 'CENTRO', '21400', 12);
INSERT INTO precios_actuales (place_id, producto, centavos, desde, banderas) VALUES (17, 'regular', 2799, '2026-12-23', 'SALTO_BRUSCO,SOBRE_TOPE');
INSERT INTO precios_actuales (place_id, producto, centavos, desde, banderas) VALUES (17, 'premium', 2700, '2026-12-20', '');
INSERT INTO precios_actuales (place_id, producto, centavos, desde, banderas) VALUES (17, 'diesel', 2750, '2026-12-20', 'SOBRE_TOPE');
INSERT INTO estaciones (place_id, permiso, razon_social, lat, lon, cve_ent, cve_mun, banderas, alta, actualizada) VALUES (18, 'PL/9018/EXP/ES/2016', 'Combustibles Inventados 18 SA de CV', 32.568, -116.615, '02', '003', '', '2026-12-15', '2026-12-23');
INSERT INTO direcciones (place_id, edicion, eval_baja, tipo_vial, calle, numero, tipo_asent, colonia, cp, distancia) VALUES (18, 'denue-2026-05-v4', 0, NULL, NULL, NULL, 'COLONIA', 'EL PEDREGAL', '21460', 30);
INSERT INTO precios_actuales (place_id, producto, centavos, desde, banderas) VALUES (18, 'regular', 2400, '2026-12-20', '');
INSERT INTO estaciones (place_id, permiso, razon_social, lat, lon, cve_ent, cve_mun, banderas, alta, actualizada) VALUES (19, 'PL/9019/EXP/ES/2016', 'Combustibles Inventados 19 SA de CV', 0, 0, '02', '003', 'FUERA_DE_MEXICO', '2026-12-15', '2026-12-23');
INSERT INTO direcciones (place_id, edicion, eval_baja, tipo_vial, calle, numero, tipo_asent, colonia, cp, distancia) VALUES (19, 'denue-2026-05-v4', 0, 'CALLE', 'OCAMPO', '3', 'COLONIA', 'CENTRO', '21400', 20);
INSERT INTO precios_actuales (place_id, producto, centavos, desde, banderas) VALUES (19, 'regular', 2405, '2026-12-20', '');
INSERT INTO periodos_precio (place_id, producto, desde, hasta, centavos) VALUES (1, 'regular', '2026-12-15', '2026-12-18', 2329), (1, 'regular', '2026-12-18', '2026-12-20', 2319), (1, 'premium', '2026-12-15', '2026-12-20', 2499), (1, 'regular', '2026-12-13', '2026-12-14', 3);
-- La 11 no trae diésel publicado: la CNE manda dos precios.
INSERT INTO cuarentena (place_id, producto, fecha_cne, motivo, valores) VALUES (11, 'diesel', '2026-12-23', 'CONFLICTO_DUPLICADO', '27|25.2');
INSERT INTO ingestas (fecha_cne, sha256_precios, sha256_ubicaciones, estado, estaciones, precios, cambios, en_cuarentena, creada, cargada_en) VALUES ('2026-12-23', 'semilla', 'semilla', 'cargada', 18, 46, 0, 0, '2026-12-23T00:30:00Z', '2026-12-23T00:31:00Z');
-- Agregados diarios: el 23 es el promedio real de esta semilla (si cambia un precio, cambia aquí);
-- los días previos llevan una diferencia inventada y el 16 falta a propósito (un hueco).
WITH dias (fecha, dif) AS (VALUES ('2026-12-10', 31), ('2026-12-11', 28), ('2026-12-12', 24), ('2026-12-13', 24), ('2026-12-14', 26), ('2026-12-15', 19), ('2026-12-17', 15), ('2026-12-18', 15), ('2026-12-19', 11), ('2026-12-20', 6), ('2026-12-21', 8), ('2026-12-22', 3), ('2026-12-23', 0), ('2026-12-09', 31)),
base (ambito, clave, producto, minimo, promedio, n) AS (VALUES 
  ('pais', 'MX', 'diesel', 2586, 2624, 14),
  ('pais', 'MX', 'premium', 2508, 2561, 14),
  ('pais', 'MX', 'regular', 1900, 2390, 47),
  ('estado', '02', 'diesel', 2586, 2625, 13),
  ('estado', '02', 'premium', 2508, 2562, 13),
  ('estado', '02', 'regular', 2309, 2392, 16),
  ('estado', '14', 'diesel', 2610, 2610, 1),
  ('estado', '14', 'premium', 2560, 2560, 1),
  ('estado', '14', 'regular', 2350, 2350, 1),
  ('municipio', '02003', 'diesel', 2650, 2700, 2),
  ('municipio', '02003', 'premium', 2620, 2660, 2),
  ('municipio', '02003', 'regular', 2390, 2481, 5),
  ('municipio', '02004', 'diesel', 2586, 2612, 11),
  ('municipio', '02004', 'premium', 2508, 2544, 11),
  ('municipio', '02004', 'regular', 2309, 2350, 10),
  ('municipio', '14039', 'diesel', 2610, 2610, 1),
  ('municipio', '14039', 'premium', 2560, 2560, 1),
  ('municipio', '14039', 'regular', 2350, 2350, 1))
INSERT INTO agregados_diarios (ambito, clave, producto, fecha_cne, minimo, mediana, promedio, n)
SELECT ambito, clave, producto, fecha, minimo + dif, promedio + dif, promedio + dif, n FROM base CROSS JOIN dias;
-- Un municipio con 24 estaciones, para la lista larga (plegada y con filtro). Todas cuestan el
-- promedio nacional de la regular, así que ese promedio no cambia; solo las 5 primeras tienen calle.
INSERT INTO entidades (cve_ent, nombre, slug) VALUES ('22', 'Querétaro', 'queretaro');
INSERT INTO municipios (cvegeo, cve_ent, cve_mun, nombre, slug) VALUES ('22014', '22', '014', 'Querétaro', 'queretaro');
WITH RECURSIVE n (i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 24)
INSERT INTO estaciones (place_id, permiso, razon_social, lat, lon, cve_ent, cve_mun, banderas, alta, actualizada)
SELECT 100 + i, 'PL/' || (9100 + i) || '/EXP/ES/2016', 'Combustibles Inventados ' || (100 + i) || ' SA de CV', 20.5 + i * 0.01, -100.4, '22', '014', '', '2026-12-15', '2026-12-20' FROM n;
WITH RECURSIVE n (i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 24)
INSERT INTO direcciones (place_id, edicion, eval_baja, tipo_vial, calle, numero, tipo_asent, colonia, cp, distancia)
SELECT 100 + i, 'denue-2026-05-v4', 0, CASE WHEN i <= 5 THEN 'CALLE' END, CASE WHEN i <= 5 THEN 'CORREGIDORA' END, CASE WHEN i <= 5 THEN i * 10 END, CASE WHEN i = 5 THEN 'COLONIA' END, CASE WHEN i = 5 THEN 'EL ÁLAMO' END, NULL, 12 FROM n;
WITH RECURSIVE n (i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 24)
INSERT INTO precios_actuales (place_id, producto, centavos, desde, banderas) SELECT 100 + i, 'regular', 2390, '2026-12-20', '' FROM n;
INSERT INTO agregados_diarios (ambito, clave, producto, fecha_cne, minimo, mediana, promedio, n) VALUES ('estado', '22', 'regular', '2026-12-23', 1900, 2390, 2390, 30), ('municipio', '22014', 'regular', '2026-12-23', 2390, 2390, 2390, 24),
-- El día anterior, para que su regular tenga gráfica y su premium no.
('municipio', '22014', 'regular', '2026-12-22', 2390, 2390, 2390, 24);
-- Un municipio con un precio atípico (ATIPICO_BAJO): cinco estaciones a 2488 y una a 1900. Su
-- promedio es otra vez el nacional. Queda a más de 25 km de Querétaro, en la zona vecina. Los permisos
-- de las otras cinco y el de la estación 9 son de los que src/lib/marcas/estaciones.json da como G500
-- (RF-013): si la lista cambia, se cambian aquí.
INSERT INTO municipios (cvegeo, cve_ent, cve_mun, nombre, slug) VALUES ('22016', '22', '016', 'San Juan del Río', 'san-juan-del-rio');
WITH RECURSIVE n (i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 6)
INSERT INTO estaciones (place_id, permiso, razon_social, lat, lon, cve_ent, cve_mun, banderas, alta, actualizada)
SELECT 200 + i, json_extract('["PL/9201/EXP/ES/2016","PL/1013/EXP/ES/2015","PL/1015/EXP/ES/2015","PL/1018/EXP/ES/2015","PL/1019/EXP/ES/2015","PL/1020/EXP/ES/2015"]', '$[' || (i - 1) || ']'), 'Combustibles Inventados ' || (200 + i) || ' SA de CV', 20.38 + i * 0.01, -99.9, '22', '016', '', '2026-12-15', '2026-12-20' FROM n;
WITH RECURSIVE n (i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 6)
INSERT INTO precios_actuales (place_id, producto, centavos, desde, banderas) SELECT 200 + i, 'regular', CASE WHEN i = 1 THEN 1900 ELSE 2488 END, '2026-12-15', '' FROM n;
INSERT INTO agregados_diarios (ambito, clave, producto, fecha_cne, minimo, mediana, promedio, n) VALUES ('municipio', '22016', 'regular', '2026-12-23', 1900, 2488, 2390, 6);
