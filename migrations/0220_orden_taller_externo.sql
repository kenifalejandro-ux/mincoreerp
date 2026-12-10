-- Migración 0220: la orden de trabajo puede ir a un TALLER EXTERNO en vez de a un mecánico propio (F3).
-- Se guarda el nombre del taller escrito a mano. Una orden tiene mecánico O taller, nunca los dos.
ALTER TABLE ordenes_trabajo ADD COLUMN IF NOT EXISTS taller_externo VARCHAR(150);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ordenes_trabajo_taller_externo_check') THEN
    ALTER TABLE ordenes_trabajo ADD CONSTRAINT ordenes_trabajo_taller_externo_check
      CHECK (taller_externo IS NULL OR (asignado_a IS NULL AND btrim(taller_externo) <> ''));
  END IF;
END $$;
