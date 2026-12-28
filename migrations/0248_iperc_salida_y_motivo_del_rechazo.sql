-- IPERC: si el conductor de mina puede empezar la tarea y por qué se lo rechazaron (#803).
--
-- `salida` es lo que resultó de SUS respuestas al enviarlo (ver src/modules/iperc/salida.ts):
--   sale    → empieza al firmar, sin esperar al líder.
--   espera  → marcó algo delicado (altura, izaje, PETAR…): espera a que el líder o SSOMA lo confirme.
--   no_sale → algo impide la tarea (riesgo residual ALTO, herramientas en mal estado).
-- `salida_motivos`: qué lo hizo esperar o no salir, con las palabras del formato. Se guarda lo que se le dijo ese día:
-- si la regla cambia después, los IPERC ya llenados no cambian.
-- `motivo_rechazo`: lo que escribió quien lo rechazó.
--
-- NULL = los IPERC anteriores y los que no llena un conductor de mina (oficina y líderes siguen como hoy).
ALTER TABLE ipercs
  ADD COLUMN IF NOT EXISTS salida         VARCHAR(10),
  ADD COLUMN IF NOT EXISTS salida_motivos TEXT[],
  ADD COLUMN IF NOT EXISTS motivo_rechazo VARCHAR(500);

DO $$ BEGIN
  ALTER TABLE ipercs ADD CONSTRAINT ipercs_salida_check
    CHECK (salida IS NULL OR salida IN ('sale', 'espera', 'no_sale'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
