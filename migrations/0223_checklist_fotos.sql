-- Migración 0223: foto de una falla de un checklist (opcional, una por pregunta fallada).
--
-- La imagen vive en el almacenamiento de archivos; aquí queda la fila que la referencia. Se identifica por el
-- checklist y la pregunta (así el celular la puede mandar sin señal, antes de conocer ningún id del servidor).
-- `checklist_id` va SIN FK: `checklists` está particionada (mismo criterio que ordenes_trabajo.checklist_id, 0207);
-- el borrado de un checklist se lleva sus fotos desde la aplicación.

ALTER TABLE usuarios NO FORCE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS checklist_fotos (
  id             SERIAL PRIMARY KEY,
  tenant_id      UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  checklist_id   INTEGER NOT NULL,
  descripcion    VARCHAR(300) NOT NULL,
  storage_driver VARCHAR(10) NOT NULL CHECK (storage_driver IN ('local', 's3')),
  storage_key    TEXT NOT NULL,
  mime           VARCHAR(50) NOT NULL CHECK (mime IN ('image/jpeg', 'image/png')),
  bytes          INTEGER NOT NULL CHECK (bytes > 0),
  creado_en      TIMESTAMPTZ NOT NULL DEFAULT now(),
  subido_por     UUID REFERENCES usuarios(id) ON DELETE SET NULL
);

-- Una foto por falla: un reenvío (se perdió la respuesta) no la duplica.
CREATE UNIQUE INDEX IF NOT EXISTS idx_checklist_fotos_falla
  ON checklist_fotos (tenant_id, checklist_id, descripcion);
CREATE INDEX IF NOT EXISTS idx_checklist_fotos_subido_por
  ON checklist_fotos (subido_por) WHERE subido_por IS NOT NULL;

ALTER TABLE checklist_fotos ENABLE ROW LEVEL SECURITY;
ALTER TABLE checklist_fotos FORCE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'checklist_fotos' AND policyname = 'tenant_isolation'
  ) THEN
    CREATE POLICY tenant_isolation ON checklist_fotos
      USING (tenant_id = current_setting('app.tenant_id')::uuid)
      WITH CHECK (tenant_id = current_setting('app.tenant_id')::uuid);
  END IF;
END $$;

ALTER TABLE usuarios FORCE ROW LEVEL SECURITY;
