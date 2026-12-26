-- IPERC: la cabecera y las verificaciones del formato FOR-SIG-SIC-013 v2.0 de la mina (#771, PR 2b).
--
-- Lo que el papel pide además de la tabla de peligros:
--   · CARA 1: lugar, clasificación de la tarea (rutinaria / no rutinaria / crítica), PETS, si además del PETS requiere
--     PETAR, orden de trabajo, y los equipos, herramientas y materiales/productos químicos de la tarea.
--   · CARA 2: las verificaciones Sí/No (EPP, orden y limpieza, herramientas y equipos y, si requiere PETAR, cuáles).
-- «¿Se revisó la matriz IPERC de línea base?» no es una columna: es `linea_base_id IS NOT NULL`.
--
-- Todo opcional en la base: los IPERC que ya existen (de la oficina o de la versión anterior del celular) no lo traen. El
-- servidor exige la cabecera y las verificaciones completas al IPERC que se llena en el celular (sin huecos).
--
-- `verificacion` guarda lo respondido por grupo y concepto, con los ids ESTABLES del catálogo de la versión del formato
-- (`{"epp": {"casco": true, "respirador": false}, ...}`): lo que se firmó se reimprime con lo que se firmó aunque la mina
-- cambie su lista. Un valor es siempre true o false: no hay casillas «sin marcar».
-- Aparte de `area_frente` (el ÁREA del formato), `lugar` es el LUGAR del formato.
ALTER TABLE ipercs
  ADD COLUMN IF NOT EXISTS lugar               VARCHAR(200),
  ADD COLUMN IF NOT EXISTS clasificacion       VARCHAR(12),
  ADD COLUMN IF NOT EXISTS pets                VARCHAR(200),
  ADD COLUMN IF NOT EXISTS requiere_petar      BOOLEAN,
  ADD COLUMN IF NOT EXISTS orden_trabajo       VARCHAR(100),
  ADD COLUMN IF NOT EXISTS equipos_usados      VARCHAR(300),
  ADD COLUMN IF NOT EXISTS herramientas_usadas VARCHAR(300),
  ADD COLUMN IF NOT EXISTS materiales_usados   VARCHAR(300),
  ADD COLUMN IF NOT EXISTS verificacion        JSONB;

DO $$ BEGIN
  ALTER TABLE ipercs ADD CONSTRAINT ipercs_clasificacion_check
    CHECK (clasificacion IS NULL OR clasificacion IN ('rutinaria', 'no_rutinaria', 'critica'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE ipercs ADD CONSTRAINT ipercs_verificacion_objeto_check
    CHECK (verificacion IS NULL OR jsonb_typeof(verificacion) = 'object');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
