-- IPERC: el texto de las líneas «Otros:» del formato FOR-SIG-SIC-013 v2.0 (#771, PR 2b-bis).
--
-- En el papel, «Orden y limpieza», «Herramientas y equipos» y «PETAR» terminan con una línea «Otros:» donde la persona
-- escribe qué más verificó y marca Sí/No. El Sí/No vive en `verificacion` (siempre true/false); lo que escribió, aquí:
-- `{"orden_limpieza": "Iluminación del pasadizo", "petar": "Trabajo en techo"}` (grupo → texto).
--
-- Opcional: los IPERC anteriores no lo traen, y una línea «Otros:» sin escribir no se guarda.
ALTER TABLE ipercs
  ADD COLUMN IF NOT EXISTS verificacion_otros JSONB;

DO $$ BEGIN
  ALTER TABLE ipercs ADD CONSTRAINT ipercs_verificacion_otros_objeto_check
    CHECK (verificacion_otros IS NULL OR jsonb_typeof(verificacion_otros) = 'object');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
