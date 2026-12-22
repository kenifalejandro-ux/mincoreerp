-- Unidades y líderes (#740, PR 2): un traspaso puede ser temporal («hasta el 30/12»). La fecha es el ÚLTIMO día con
-- el líder temporal; al día siguiente (hora de Lima) la unidad vuelve sola al líder anterior.
--   hasta               último día con el líder temporal. Solo los traspasos temporales la llevan.
--   regreso_estado      pendiente   · todavía no llega la fecha
--                       devuelto    · volvió al líder anterior
--                       cancelado   · alguien movió la unidad a mano antes de la fecha (manda lo último que se hizo)
--                       no_devuelto · llegó la fecha pero el líder anterior ya no está disponible; la unidad se queda
--                                     donde está y el administrador decide
--   regreso_resuelto_en cuándo dejó de estar pendiente.
-- Una fila temporal siempre tiene líder anterior (`de_leader_id`): una unidad que no tenía líder no tiene a quién volver.
ALTER TABLE mantenimiento_traspasos_unidad
  ADD COLUMN IF NOT EXISTS hasta DATE,
  ADD COLUMN IF NOT EXISTS regreso_estado VARCHAR(12),
  ADD COLUMN IF NOT EXISTS regreso_resuelto_en TIMESTAMPTZ;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'mantenimiento_traspasos_regreso_coherente'
  ) THEN
    ALTER TABLE mantenimiento_traspasos_unidad
      ADD CONSTRAINT mantenimiento_traspasos_regreso_coherente CHECK (
        (hasta IS NULL AND regreso_estado IS NULL AND regreso_resuelto_en IS NULL)
        OR (hasta IS NOT NULL AND regreso_estado IN ('pendiente', 'devuelto', 'cancelado', 'no_devuelto')
            AND (regreso_estado = 'pendiente') = (regreso_resuelto_en IS NULL))
      );
  END IF;
END $$;

-- El proceso diario solo mira los pendientes.
CREATE INDEX IF NOT EXISTS idx_mantenimiento_traspasos_pendientes
  ON mantenimiento_traspasos_unidad (tenant_id, hasta) WHERE regreso_estado = 'pendiente';
