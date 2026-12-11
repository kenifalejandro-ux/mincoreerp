-- Migración 0222: fotos de una orden de trabajo (F8).
--
-- La imagen vive en el almacenamiento de archivos (R2 o disco, el mismo de Documentos); aquí queda la fila que la
-- referencia. Son datos de la orden: su dueño es `ordenes_trabajo` y caen con ella. Las FK apuntan a tablas con
-- FORCE RLS: se abre la ventana NO FORCE (como en la 0216) y se cierra al final.

ALTER TABLE ordenes_trabajo NO FORCE ROW LEVEL SECURITY;
ALTER TABLE usuarios NO FORCE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS orden_trabajo_fotos (
  id               SERIAL PRIMARY KEY,
  tenant_id        UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  orden_trabajo_id INTEGER NOT NULL REFERENCES ordenes_trabajo(id) ON DELETE CASCADE,
  storage_driver   VARCHAR(10) NOT NULL CHECK (storage_driver IN ('local', 's3')),
  storage_key      TEXT NOT NULL,
  mime             VARCHAR(50) NOT NULL CHECK (mime IN ('image/jpeg', 'image/png')),
  bytes            INTEGER NOT NULL CHECK (bytes > 0),
  creado_en        TIMESTAMPTZ NOT NULL DEFAULT now(),
  subido_por       UUID REFERENCES usuarios(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_orden_trabajo_fotos_orden
  ON orden_trabajo_fotos (orden_trabajo_id, id);
CREATE INDEX IF NOT EXISTS idx_orden_trabajo_fotos_tenant
  ON orden_trabajo_fotos (tenant_id, orden_trabajo_id);
CREATE INDEX IF NOT EXISTS idx_orden_trabajo_fotos_subido_por
  ON orden_trabajo_fotos (subido_por) WHERE subido_por IS NOT NULL;

ALTER TABLE orden_trabajo_fotos ENABLE ROW LEVEL SECURITY;
ALTER TABLE orden_trabajo_fotos FORCE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'orden_trabajo_fotos' AND policyname = 'tenant_isolation'
  ) THEN
    CREATE POLICY tenant_isolation ON orden_trabajo_fotos
      USING (tenant_id = current_setting('app.tenant_id')::uuid)
      WITH CHECK (tenant_id = current_setting('app.tenant_id')::uuid);
  END IF;
END $$;

ALTER TABLE ordenes_trabajo FORCE ROW LEVEL SECURITY;
ALTER TABLE usuarios FORCE ROW LEVEL SECURITY;
