-- Conservación de checklists e IPERC (#730): cuántos años se guardan antes de poder eliminarse. Nadie elimina un
-- checklist ni un IPERC aprobado antes de cumplir el plazo; al cumplirlo pasan a «vencidos» y solo el administrador
-- puede eliminarlos (nada se borra solo). El plazo se cuenta desde la fecha de creación y es por empresa.
-- La API solo deja guardar de 5 a 50 años; el 0 existe para que las pruebas puedan envejecer un registro al instante.
ALTER TABLE mantenimiento_config
  ADD COLUMN IF NOT EXISTS retencion_anios SMALLINT NOT NULL DEFAULT 20;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'mantenimiento_config_retencion_anios') THEN
    ALTER TABLE mantenimiento_config
      ADD CONSTRAINT mantenimiento_config_retencion_anios CHECK (retencion_anios BETWEEN 0 AND 50);
  END IF;
END $$;
