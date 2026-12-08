-- ═══════════════════════════════════════════════════════════════════════════
-- Migración: tarifa por hora del taller y presupuesto mensual de mantenimiento (M14, costos)
--
--   tarifa_hora          soles por hora de taller: valoriza las horas de las órdenes (0216). NULL = sin definir
--                        (la mano de obra queda «sin valorizar»; no es cero).
--   presupuesto_mensual  soles al mes para mantenimiento; Indicadores lo prorratea al periodo. NULL = sin
--                        presupuesto (no hay ✓/✗).
--
-- Una sola tarifa por empresa (no por mecánico: no se guardan sueldos) y un solo presupuesto (no por área).
-- Aditiva e idempotente: las filas que ya existen quedan con NULL.
-- ═══════════════════════════════════════════════════════════════════════════

ALTER TABLE mantenimiento_config
  ADD COLUMN IF NOT EXISTS tarifa_hora         NUMERIC(10,2)
    CHECK (tarifa_hora IS NULL OR tarifa_hora >= 0),
  ADD COLUMN IF NOT EXISTS presupuesto_mensual NUMERIC(14,2)
    CHECK (presupuesto_mensual IS NULL OR presupuesto_mensual >= 0);
