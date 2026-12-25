-- IPERC con la matriz de riesgo del formato FOR-SIG-SIC-013 v2.0 de la mina (#771, PR 2a).
--
-- La matriz de la mina es 5×5, no un producto: la probabilidad va en letras (A común … E prácticamente imposible), la
-- severidad en números (1 catastrófico … 5 menor, INVERTIDA) y el cruce da un ranking de 1 a 25 que sale de una TABLA
-- de consulta (la del código, versionada con el formato). El ranking cae en una banda: A alto (1-8), M medio (9-15),
-- B bajo (16-25). Cada peligro lleva el riesgo INICIAL y el RESIDUAL (el que queda con las medidas de control).
--
-- Lo viejo (probabilidad/severidad de 1 a 4 y `nivel_riesgo` = su producto) NO se convierte: una letra y un 1-5 no salen
-- de un 1-4 sin inventar una evaluación de seguridad. Se conserva solo para consulta (las columnas pasan a admitir
-- NULL) y las líneas base viejas quedan «por re-evaluar»: la oficina o SSOMA las evalúa en 5×5 y hasta entonces no se
-- ofrecen para llenar en el celular. Un IPERC ya emitido con la evaluación vieja se queda tal cual.

-- Lo viejo ya no es obligatorio: las filas nuevas no lo llevan.
ALTER TABLE iperc_linea_base_items
  ALTER COLUMN probabilidad DROP NOT NULL,
  ALTER COLUMN severidad DROP NOT NULL;
ALTER TABLE iperc_items
  ALTER COLUMN probabilidad DROP NOT NULL,
  ALTER COLUMN severidad DROP NOT NULL;

-- La evaluación 5×5, inicial y residual. Son datos guardados (no calculados por la base) porque la tabla de consulta
-- pertenece a la versión del formato y la mina puede cambiarla: lo que se firmó se reimprime con lo que se firmó.
ALTER TABLE iperc_linea_base_items
  ADD COLUMN IF NOT EXISTS prob_inicial    CHAR(1),
  ADD COLUMN IF NOT EXISTS sev_inicial     SMALLINT,
  ADD COLUMN IF NOT EXISTS ranking_inicial SMALLINT,
  ADD COLUMN IF NOT EXISTS banda_inicial   CHAR(1),
  ADD COLUMN IF NOT EXISTS prob_residual    CHAR(1),
  ADD COLUMN IF NOT EXISTS sev_residual     SMALLINT,
  ADD COLUMN IF NOT EXISTS ranking_residual SMALLINT,
  ADD COLUMN IF NOT EXISTS banda_residual   CHAR(1);

ALTER TABLE iperc_items
  ADD COLUMN IF NOT EXISTS prob_inicial    CHAR(1),
  ADD COLUMN IF NOT EXISTS sev_inicial     SMALLINT,
  ADD COLUMN IF NOT EXISTS ranking_inicial SMALLINT,
  ADD COLUMN IF NOT EXISTS banda_inicial   CHAR(1),
  ADD COLUMN IF NOT EXISTS prob_residual    CHAR(1),
  ADD COLUMN IF NOT EXISTS sev_residual     SMALLINT,
  ADD COLUMN IF NOT EXISTS ranking_residual SMALLINT,
  ADD COLUMN IF NOT EXISTS banda_residual   CHAR(1);

-- Valores válidos, y evaluación completa o ausente: nunca a medias (inicial y residual van juntos).
DO $$
DECLARE t text;
BEGIN
  FOR t IN SELECT unnest(ARRAY['iperc_linea_base_items', 'iperc_items'])
  LOOP
    BEGIN
      EXECUTE format(
        'ALTER TABLE %I ADD CONSTRAINT %I CHECK (
           num_nonnulls(prob_inicial, sev_inicial, ranking_inicial, banda_inicial,
                        prob_residual, sev_residual, ranking_residual, banda_residual) = 0
           OR (num_nonnulls(prob_inicial, sev_inicial, ranking_inicial, banda_inicial,
                            prob_residual, sev_residual, ranking_residual, banda_residual) = 8
               AND prob_inicial IN (''A'', ''B'', ''C'', ''D'', ''E'')
               AND prob_residual IN (''A'', ''B'', ''C'', ''D'', ''E'')
               AND sev_inicial BETWEEN 1 AND 5 AND sev_residual BETWEEN 1 AND 5
               AND ranking_inicial BETWEEN 1 AND 25 AND ranking_residual BETWEEN 1 AND 25
               AND banda_inicial IN (''A'', ''M'', ''B'') AND banda_residual IN (''A'', ''M'', ''B''))
         )', t, t || '_evaluacion_5x5_check');
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
  END LOOP;
END $$;
