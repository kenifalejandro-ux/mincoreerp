-- ═══════════════════════════════════════════════════════════════════════════
-- Migración: servicios de preventivo programados (M10)
--
-- Programar un MP crea una orden de trabajo preventiva (la fecha, el mecánico y las tareas viven en la orden,
-- que es del módulo Órdenes de trabajo). Esta tabla es de Mantenimiento y guarda lo que la orden no sabe:
--   nivel / paso   qué MP se programó y en qué posición del ciclo del plan (empieza en 0)
--   hora, lugar    cuándo y dónde se hace
--   duracion_horas cuánto se calcula que dura
--
-- Cuando la orden se completa o se cancela, la programación deja de estar «abierta»: no se borra. Si la orden
-- se elimina, esta fila se va con ella. Aditiva e idempotente. Las FK nuevas apuntan a tablas con FORCE RLS: se
-- abre la ventana NO FORCE (como en la 0187) y se cierra al final.
-- ═══════════════════════════════════════════════════════════════════════════

ALTER TABLE equipos NO FORCE ROW LEVEL SECURITY;
ALTER TABLE usuarios NO FORCE ROW LEVEL SECURITY;
ALTER TABLE ordenes_trabajo NO FORCE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS mantenimiento_programaciones (
  id               BIGSERIAL PRIMARY KEY,
  tenant_id        UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  equipo_id        INTEGER NOT NULL REFERENCES equipos(id) ON DELETE CASCADE,
  orden_trabajo_id INTEGER NOT NULL REFERENCES ordenes_trabajo(id) ON DELETE CASCADE,
  nivel            SMALLINT NOT NULL CHECK (nivel BETWEEN 1 AND 3),
  paso             SMALLINT NOT NULL CHECK (paso BETWEEN 0 AND 11),
  hora             TIME NOT NULL,
  lugar            VARCHAR(100) NOT NULL CHECK (btrim(lugar) <> ''),
  duracion_horas   SMALLINT NOT NULL CHECK (duracion_horas BETWEEN 1 AND 72),
  creado_en        TIMESTAMPTZ NOT NULL DEFAULT now(),
  creado_por       UUID REFERENCES usuarios(id) ON DELETE SET NULL
);

-- Una orden, una programación (también sirve de índice de la FK a ordenes_trabajo).
CREATE UNIQUE INDEX IF NOT EXISTS uq_mantenimiento_programaciones_orden
  ON mantenimiento_programaciones (orden_trabajo_id);
CREATE INDEX IF NOT EXISTS idx_mantenimiento_programaciones_tenant
  ON mantenimiento_programaciones (tenant_id, equipo_id);
CREATE INDEX IF NOT EXISTS idx_mantenimiento_programaciones_equipo
  ON mantenimiento_programaciones (equipo_id);
CREATE INDEX IF NOT EXISTS idx_mantenimiento_programaciones_creado_por
  ON mantenimiento_programaciones (creado_por) WHERE creado_por IS NOT NULL;

ALTER TABLE mantenimiento_programaciones ENABLE ROW LEVEL SECURITY;
ALTER TABLE mantenimiento_programaciones FORCE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'mantenimiento_programaciones' AND policyname = 'tenant_isolation'
  ) THEN
    CREATE POLICY tenant_isolation ON mantenimiento_programaciones
      USING (tenant_id = current_setting('app.tenant_id')::uuid)
      WITH CHECK (tenant_id = current_setting('app.tenant_id')::uuid);
  END IF;
END $$;

ALTER TABLE equipos FORCE ROW LEVEL SECURITY;
ALTER TABLE usuarios FORCE ROW LEVEL SECURITY;
ALTER TABLE ordenes_trabajo FORCE ROW LEVEL SECURITY;
