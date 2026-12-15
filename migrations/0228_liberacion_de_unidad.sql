-- ═══════════════════════════════════════════════════════════════════════════
-- Migración: el líder libera la unidad (F5)
--
-- Regla de la empresa (apagada por defecto): después de completar la orden, y de la conformidad del jefe si
-- también está encendida, la unidad sigue parada hasta que el líder la libera con un botón. Queda su nombre,
-- fecha y hora.
--
-- Como la conformidad (0210), la orden guarda si la exige al COMPLETARSE (requiere_liberacion): encender o
-- apagar la regla después no cambia las órdenes ya cerradas. Las horas perdidas de la unidad corren hasta el
-- último de estos pasos, no hasta la fecha de cierre.
-- ═══════════════════════════════════════════════════════════════════════════

ALTER TABLE mantenimiento_config
  ADD COLUMN IF NOT EXISTS exige_liberacion BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE ordenes_trabajo
  ADD COLUMN IF NOT EXISTS requiere_liberacion BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS liberada_en TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS liberada_por UUID REFERENCES usuarios(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_ordenes_trabajo_por_liberar
  ON ordenes_trabajo (tenant_id, id) WHERE requiere_liberacion AND liberada_en IS NULL;

CREATE INDEX IF NOT EXISTS idx_ordenes_trabajo_liberada_por
  ON ordenes_trabajo (liberada_por) WHERE liberada_por IS NOT NULL;
