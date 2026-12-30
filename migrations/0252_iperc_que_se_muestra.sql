-- 0252: «Qué se muestra» (#837). SSOMA elige, por tarea (línea base), qué riesgos críticos y qué EPP ve quien llena el
-- IPERC. Se guarda lo que se OCULTA: vacío = se muestra todo, y un ítem que se agregue al formato aparece solo.
-- `ocultos_en` dice desde cuándo rige: lo llenado antes de ese cambio no se reutiliza con «Todo igual» (#836).
ALTER TABLE iperc_lineas_base
  ADD COLUMN IF NOT EXISTS ocultos JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS ocultos_en TIMESTAMPTZ;
