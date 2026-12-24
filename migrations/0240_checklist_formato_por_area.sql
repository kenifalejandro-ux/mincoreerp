-- Checklist: el formato se elige según el área de la unidad (#770). Cada formato puede quedar ligado a UNA área de
-- Mantenimiento (`mantenimiento_areas`); al llenar, el celular propone el formato del área de la unidad. Sin área
-- el formato sigue siendo uno que se elige a mano, como hasta hoy. Si el área se borra, el formato queda sin área.
-- Es configuración por empresa: nada de esto se fija en código.
ALTER TABLE checklist_plantillas
  ADD COLUMN IF NOT EXISTS area_id BIGINT REFERENCES mantenimiento_areas(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_checklist_plantillas_area
  ON checklist_plantillas (area_id) WHERE area_id IS NOT NULL;
