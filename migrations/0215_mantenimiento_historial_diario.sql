-- ═══════════════════════════════════════════════════════════════════════════
-- Migración: historial diario de mantenimiento (M13)
--
-- Una foto por unidad y día, que guarda una tarea nocturna. Con esto las barras de Indicadores dejan de ser
-- «el valor de hoy» y pasan a ser una serie real (el cumplimiento del preventivo no se puede reconstruir hacia
-- atrás: depende de las lecturas de ese día).
--
--   estado_unidad      operativa / en_mantenimiento / detenida, como lo calculó el servidor al sacar la foto
--   estado_preventivo  al_dia / proximo / vencido / sin_datos; NULL = la unidad no tiene plan
--   horas_perdidas     horas de órdenes correctivas de ESE día (D3, tope 24); NULL = la empresa no tiene
--                      Órdenes de trabajo (no es cero: no se sabe)
--
-- Es una FOTO: sobrevive a que la unidad se quite o cambie de área, por eso `equipo_id` y `area_id` NO son FK
-- (y así esta migración no necesita abrir la ventana NO FORCE de `equipos`). Una foto no se reescribe: la
-- clave (tenant, fecha, unidad) es única y repetir un día no pisa lo guardado. Lleva `id` serial porque el
-- respaldo de la empresa lo necesita para restaurar y clonar (se declara en el registry con sus `fks` para
-- remapear unidad y área al clonar). Aditiva e idempotente.
-- ═══════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS mantenimiento_historial_diario (
  id                BIGSERIAL PRIMARY KEY,
  tenant_id         UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  fecha             DATE NOT NULL,
  equipo_id         INTEGER NOT NULL,
  tipo              VARCHAR(100) NOT NULL,
  area_id           INTEGER,
  propiedad         VARCHAR(10) NOT NULL CHECK (propiedad IN ('propia', 'alquilada')),
  estado_unidad     VARCHAR(16) NOT NULL
                    CHECK (estado_unidad IN ('operativa', 'en_mantenimiento', 'detenida')),
  estado_preventivo VARCHAR(10)
                    CHECK (estado_preventivo IS NULL
                           OR estado_preventivo IN ('al_dia', 'proximo', 'vencido', 'sin_datos')),
  horas_perdidas    NUMERIC(5,2) CHECK (horas_perdidas IS NULL OR horas_perdidas BETWEEN 0 AND 24),
  creado_en         TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT mantenimiento_historial_diario_unica UNIQUE (tenant_id, fecha, equipo_id)
);

ALTER TABLE mantenimiento_historial_diario ENABLE ROW LEVEL SECURITY;
ALTER TABLE mantenimiento_historial_diario FORCE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'mantenimiento_historial_diario'
      AND policyname = 'tenant_isolation'
  ) THEN
    CREATE POLICY tenant_isolation ON mantenimiento_historial_diario
      USING (tenant_id = current_setting('app.tenant_id')::uuid)
      WITH CHECK (tenant_id = current_setting('app.tenant_id')::uuid);
  END IF;
END $$;
