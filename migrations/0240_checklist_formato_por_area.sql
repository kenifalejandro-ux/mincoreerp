-- Checklist: el formato se elige según el área de la unidad (#770). Qué formato corresponde a cada área es
-- configuración de Mantenimiento (de ahí salen las áreas y el área de cada unidad), así que el vínculo vive en una
-- tabla suya: un formato sirve a UNA área (una área puede tener varios formatos). Al llenar, el celular propone el
-- formato del área de la unidad. Checklists lee esta tabla solo si la empresa tiene Mantenimiento (`opcionales`).
-- Si el área o el formato se borran, el vínculo desaparece y el formato vuelve a elegirse a mano.
CREATE TABLE IF NOT EXISTS mantenimiento_area_formatos (
  id           SERIAL PRIMARY KEY,
  tenant_id    UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  area_id      BIGINT NOT NULL REFERENCES mantenimiento_areas(id) ON DELETE CASCADE,
  plantilla_id INTEGER NOT NULL REFERENCES checklist_plantillas(id) ON DELETE CASCADE,
  creado_en    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, plantilla_id)
);

CREATE INDEX IF NOT EXISTS idx_mantenimiento_area_formatos_area
  ON mantenimiento_area_formatos (area_id);

ALTER TABLE mantenimiento_area_formatos ENABLE ROW LEVEL SECURITY;
ALTER TABLE mantenimiento_area_formatos FORCE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
     WHERE schemaname = 'public' AND tablename = 'mantenimiento_area_formatos'
       AND policyname = 'tenant_isolation'
  ) THEN
    CREATE POLICY tenant_isolation ON mantenimiento_area_formatos
      USING (tenant_id = current_setting('app.tenant_id')::uuid)
      WITH CHECK (tenant_id = current_setting('app.tenant_id')::uuid);
  END IF;
END $$;
