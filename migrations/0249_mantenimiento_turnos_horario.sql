-- ═══════════════════════════════════════════════════════════════════════════
-- Migración: hora de entrada y de salida de los turnos (#813)
--
-- El turno noche pasa la medianoche: la jornada ya no es el día calendario. Los turnos de la empresa ya existen
-- (0219, Mantenimiento → Configuración); acá solo ganan su horario, en hora de Lima. Opcional: sin horario, la
-- jornada dura 16 horas desde el primer registro. La regla vive en src/server/shared/utils/jornadaTurnos.ts.
--
-- Columnas vacías: ninguna empresa cambia hasta que su administrador ponga las horas.
-- ═══════════════════════════════════════════════════════════════════════════

ALTER TABLE mantenimiento_turnos ADD COLUMN IF NOT EXISTS hora_inicio TIME;
ALTER TABLE mantenimiento_turnos ADD COLUMN IF NOT EXISTS hora_fin TIME;

-- Las dos o ninguna, y distintas.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'mantenimiento_turnos_horario'
  ) THEN
    ALTER TABLE mantenimiento_turnos ADD CONSTRAINT mantenimiento_turnos_horario CHECK (
      (hora_inicio IS NULL AND hora_fin IS NULL)
      OR (hora_inicio IS NOT NULL AND hora_fin IS NOT NULL AND hora_inicio <> hora_fin)
    );
  END IF;
END $$;
