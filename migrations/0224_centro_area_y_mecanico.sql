ALTER TABLE mantenimiento_config
  ADD COLUMN IF NOT EXISTS centro_areas_por_cifra JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS lider_centro_resumido BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE ordenes_trabajo
  ADD COLUMN IF NOT EXISTS fecha_limite DATE;

CREATE INDEX IF NOT EXISTS idx_ordenes_trabajo_mecanico_fecha_limite
  ON ordenes_trabajo (tenant_id, asignado_a, fecha_limite)
  WHERE estado IN ('abierta', 'en_progreso') AND fecha_limite IS NOT NULL;
