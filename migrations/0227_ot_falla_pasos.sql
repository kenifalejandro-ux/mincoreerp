-- ═══════════════════════════════════════════════════════════════════════════
-- Migración: pasos de la OT de falla (F4)
--
-- La empresa elige quién recibe la orden que nace de un checklist:
--   · 'sin_pasos' (por defecto): como hasta ahora, sin firmas.
--   · 'lider': el líder firma la recepción y la pasa al jefe (registro; no detiene el trabajo).
--   · 'jefe': llega directo al jefe.
-- En los dos, la orden no se completa sin la firma de quien llenó el checklist.
--
-- La orden guarda con qué modo NACIÓ (recepcion_falla): encender la regla no frena las órdenes que ya
-- estaban abiertas. Las firmas no se guardan aquí: viven en firmas_registros (0226).
-- ═══════════════════════════════════════════════════════════════════════════

ALTER TABLE mantenimiento_config
  ADD COLUMN IF NOT EXISTS recepcion_ot_falla TEXT NOT NULL DEFAULT 'sin_pasos'
  CHECK (recepcion_ot_falla IN ('sin_pasos', 'lider', 'jefe'));

ALTER TABLE ordenes_trabajo
  ADD COLUMN IF NOT EXISTS recepcion_falla TEXT
  CHECK (recepcion_falla IN ('lider', 'jefe'));

ALTER TABLE ordenes_trabajo ADD COLUMN IF NOT EXISTS pasada_al_jefe_en TIMESTAMPTZ;
ALTER TABLE ordenes_trabajo
  ADD COLUMN IF NOT EXISTS pasada_al_jefe_por UUID REFERENCES usuarios(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_ordenes_trabajo_pasada_al_jefe_por
  ON ordenes_trabajo (pasada_al_jefe_por) WHERE pasada_al_jefe_por IS NOT NULL;
