-- Unidades y líderes (#740): el historial de cada vez que una unidad pasa de un líder a otro (o queda sin líder).
-- El reparto en sí vive en las reglas de alcance de siempre (`mantenimiento_leader_alcance`, tipo 'unidad'); esta
-- tabla solo guarda quién lo cambió, cuándo, de quién a quién y por qué (descanso, vacaciones, cambio de turno…).
CREATE TABLE IF NOT EXISTS mantenimiento_traspasos_unidad (
  id           BIGSERIAL PRIMARY KEY,
  tenant_id    UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  equipo_id    INTEGER NOT NULL REFERENCES equipos(id) ON DELETE CASCADE,
  -- Null = no tenía líder (de) o queda sin líder (a). Si el usuario se borra, queda el registro sin nombre.
  de_leader_id UUID REFERENCES usuarios(id) ON DELETE SET NULL,
  a_leader_id  UUID REFERENCES usuarios(id) ON DELETE SET NULL,
  motivo       VARCHAR(120) NOT NULL CHECK (length(trim(motivo)) > 0),
  cambiado_por UUID REFERENCES usuarios(id) ON DELETE SET NULL,
  cambiado_en  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_mantenimiento_traspasos_equipo
  ON mantenimiento_traspasos_unidad (tenant_id, equipo_id, cambiado_en DESC);
CREATE INDEX IF NOT EXISTS idx_mantenimiento_traspasos_reciente
  ON mantenimiento_traspasos_unidad (tenant_id, cambiado_en DESC);
CREATE INDEX IF NOT EXISTS idx_mantenimiento_traspasos_de
  ON mantenimiento_traspasos_unidad (de_leader_id) WHERE de_leader_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_mantenimiento_traspasos_a
  ON mantenimiento_traspasos_unidad (a_leader_id) WHERE a_leader_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_mantenimiento_traspasos_por
  ON mantenimiento_traspasos_unidad (cambiado_por) WHERE cambiado_por IS NOT NULL;

ALTER TABLE mantenimiento_traspasos_unidad ENABLE ROW LEVEL SECURITY;
ALTER TABLE mantenimiento_traspasos_unidad FORCE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'mantenimiento_traspasos_unidad'
      AND policyname = 'tenant_isolation'
  ) THEN
    CREATE POLICY tenant_isolation ON mantenimiento_traspasos_unidad
      USING (tenant_id = current_setting('app.tenant_id')::uuid)
      WITH CHECK (tenant_id = current_setting('app.tenant_id')::uuid);
  END IF;
END $$;
