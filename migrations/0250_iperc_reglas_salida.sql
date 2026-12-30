-- ═══════════════════════════════════════════════════════════════════════════
-- Migración: cada empresa define cuándo el conductor sale, espera o no sale (#817)
--
-- Solo se guarda lo que la empresa CAMBIÓ: un ítem sin fila usa lo de fábrica (src/modules/iperc/salida.ts). Los IPERC
-- ya llenados guardan su resultado (0248) y no se recalculan.
--
-- Tabla nueva y vacía: ninguna empresa cambia hasta que su administrador toque algo.
-- ═══════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS iperc_reglas_salida (
  id              BIGSERIAL PRIMARY KEY,
  tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  clave           VARCHAR(80) NOT NULL,
  resultado       VARCHAR(10) NOT NULL CHECK (resultado IN ('sale', 'espera', 'no_sale')),
  actualizado_en  TIMESTAMPTZ NOT NULL DEFAULT now(),
  actualizado_por UUID REFERENCES usuarios(id) ON DELETE SET NULL,
  UNIQUE (tenant_id, clave)
);

CREATE INDEX IF NOT EXISTS idx_iperc_reglas_salida_actualizado_por
  ON iperc_reglas_salida (actualizado_por) WHERE actualizado_por IS NOT NULL;

ALTER TABLE iperc_reglas_salida ENABLE ROW LEVEL SECURITY;
ALTER TABLE iperc_reglas_salida FORCE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'iperc_reglas_salida' AND policyname = 'tenant_isolation'
  ) THEN
    CREATE POLICY tenant_isolation ON iperc_reglas_salida
      USING (tenant_id = current_setting('app.tenant_id')::uuid)
      WITH CHECK (tenant_id = current_setting('app.tenant_id')::uuid);
  END IF;
END $$;
