-- IPERC: los trabajadores que ejecutan la tarea y firman el IPERC desde su propio celular (#771, PR 3b).
--
-- El formato FOR-SIG-SIC-013 trae «Datos de los Trabajadores que ejecutan la tarea», con 20 renglones: el 1 es quien
-- llenó el IPERC (ya firma con su propia cuenta) y quedan 19 para el resto del equipo. Quien llenó el IPERC elige de la
-- lista a los compañeros que deben firmar; cada uno lo ve en «Por firmar» de su IPERC y firma con SU cuenta (la firma
-- es una fila de `firmas_registros`, tipo «iperc», como la de quien lo llenó y la de quien lo aprobó).
--
-- Esta tabla guarda solo A QUIÉN SE PIDIÓ la firma. Quién firmó ya y cuándo se lee de `firmas_registros`.
-- Sin clave foránea a `ipercs`: está particionada y su clave es (id, creado_en); `firmas_registros` tampoco la usa.
CREATE TABLE IF NOT EXISTS iperc_firmantes (
  -- El respaldo de una empresa restaura cada tabla por su `id` (platformBackup.service.ts).
  id           SERIAL PRIMARY KEY,
  tenant_id    UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  iperc_id     INTEGER NOT NULL,
  usuario_id   UUID NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  -- Quién lo agregó a la lista (quien llenó el IPERC, o el administrador).
  agregado_por UUID REFERENCES usuarios(id) ON DELETE SET NULL,
  creado_en    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT iperc_firmantes_una_vez UNIQUE (tenant_id, iperc_id, usuario_id)
);

-- «Por firmar» de cada persona.
CREATE INDEX IF NOT EXISTS idx_iperc_firmantes_usuario ON iperc_firmantes (tenant_id, usuario_id);

ALTER TABLE iperc_firmantes ENABLE ROW LEVEL SECURITY;
ALTER TABLE iperc_firmantes FORCE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
     WHERE schemaname = 'public' AND tablename = 'iperc_firmantes' AND policyname = 'tenant_isolation'
  ) THEN
    CREATE POLICY tenant_isolation ON iperc_firmantes
      USING (tenant_id = current_setting('app.tenant_id')::uuid)
      WITH CHECK (tenant_id = current_setting('app.tenant_id')::uuid);
  END IF;
END $$;

-- Quién agregó a cada firmante (la clave foránea necesita su índice).
CREATE INDEX IF NOT EXISTS idx_iperc_firmantes_agregado_por ON iperc_firmantes (agregado_por);
