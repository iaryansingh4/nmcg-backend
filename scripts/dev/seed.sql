-- Dev-only seed for side-by-side comparison with the legacy FastAPI service.
-- Run AFTER the FastAPI app has created its tables (Base.metadata.create_all).

TRUNCATE tbl_sp_parameters, tbl_water_quality_parameters_data, tbl_survey_responses,
         gtbl_population_density, tbl_qual2k_pram, tbl_remote_sensing_indices RESTART IDENTITY;

INSERT INTO tbl_sp_parameters (id, name) VALUES (1, 'pH'), (2, 'BOD'), (3, 'DO');

INSERT INTO tbl_water_quality_parameters_data (sp_id, sampling_dates, phase, value, parameter, parameter_id)
SELECT sp, d::date, ph, round((7 + p * 0.37 + n * 0.113 + extract(day FROM d::date) * 0.0131)::numeric, 4)::float8, pn, p
FROM (VALUES ('SP1', 1), ('SP2', 2), ('SP10', 3), ('SP16', 4)) AS s(sp, n)
CROSS JOIN (VALUES (1, 'pH'), (2, 'BOD'), (3, 'DO')) AS q(p, pn)
CROSS JOIN (VALUES ('2025-01-05', 'pre'), ('2025-01-20', 'during'), ('2025-02-10', 'during'), ('2025-03-01', 'post')) AS t(d, ph);
-- duplicate reading on one cell (heatmap mean) + a value ending in .xx5
INSERT INTO tbl_water_quality_parameters_data (sp_id, sampling_dates, phase, value, parameter, parameter_id)
VALUES ('SP1', '2025-01-05', 'pre', 7.125, 'pH', 1), ('SP2', '2025-01-12', 'pre', 3.335, 'BOD', 2);

INSERT INTO tbl_survey_responses (index, responses, date, sector_number, age, gender, socioeconomic_status, phase, survey_name)
SELECT g,
       CASE WHEN g % 17 = 0 THEN NULL ELSE 1 + (g * 7) % 5 END,
       timestamp '2025-01-10 00:00:00' + ((g % 9) * interval '3 day') + CASE WHEN g % 11 = 0 THEN interval '0 hours' ELSE interval '0' END,
       (g % 4) + 1,
       (ARRAY['15-19','20-24','25-29','30-34','35-39','40-49','50-59','60-69','70-79','80+','unknown'])[1 + g % 11],
       (ARRAY['male','female','Male'])[1 + g % 3],
       (ARRAY['low','middle','high'])[1 + g % 3],
       (ARRAY['pre','during','post'])[1 + (g / 3) % 3],
       (ARRAY['access_sanitation_facilities','satisfaction_water_facilities','cleanliness_ghats'])[1 + g % 3]
FROM generate_series(1, 240) AS g;

INSERT INTO gtbl_population_density ("Area (Km²)", "Sector Number", date, "Density", "Population Estimate")
SELECT 2.5 + s * 0.1, s, d::date, 1000 * s + extract(day FROM d::date)::int * 13, (1000 * s + extract(day FROM d::date) * 13) * (2.5 + s * 0.1) + 0.5
FROM (VALUES (1), (2), (25)) AS a(s)
CROSS JOIN (VALUES ('2025-01-13'), ('2025-01-29'), ('2025-02-12'), ('2025-02-26')) AS b(d);

INSERT INTO tbl_qual2k_pram (distance_id, "Distance", "Date", "Value", "Parameter", layer_name)
SELECT i, 10 - i * 0.5, d::date, 2 + i * 0.137 + k, p, p || '_' || ln
FROM generate_series(0, 8) AS i
CROSS JOIN (VALUES ('BOD'), ('DO')) AS x(p)
CROSS JOIN (VALUES ('2025-02-05', '05FEB2025', 0.3), ('2025-01-13', '13JAN2025', 0.1), ('2025-01-29', '29JAN2025', 0.2)) AS y(d, ln, k);

INSERT INTO tbl_remote_sensing_indices ("Date", "SP_ID", "Index", "Value")
SELECT d::date, sp, ix, round((0.1 * n + 0.05 * m + extract(day FROM d::date) * 0.0071)::numeric, 5)::float8
FROM (VALUES ('SP1', 1), ('SP2', 2), ('SP10', 3), ('SP16', 4)) AS s(sp, n)
CROSS JOIN (VALUES ('NDWI', 1), ('NDCI', 2), ('NDTI', 3)) AS q(ix, m)
CROSS JOIN (VALUES ('2024-12-09'), ('2024-12-24'), ('2025-01-08')) AS t(d);

-- A PostGIS vector layer shaped like the geopandas-written gtbl_* tables.
DROP TABLE IF EXISTS "gtbl_GHATS_PR";
CREATE TABLE "gtbl_GHATS_PR" (id bigint, "Name" text, "Capacity" double precision, geometry geometry(Point, 4326));
INSERT INTO "gtbl_GHATS_PR" VALUES
  (1, 'Sangam Ghat', 1200.5, ST_SetSRID(ST_MakePoint(81.8847, 25.4246), 4326)),
  (2, 'Dashashwamedh', 800, ST_SetSRID(ST_MakePoint(81.8701, 25.4372), 4326)),
  (3, NULL, NULL, ST_SetSRID(ST_MakePoint(81.9012, 25.4105), 4326));
