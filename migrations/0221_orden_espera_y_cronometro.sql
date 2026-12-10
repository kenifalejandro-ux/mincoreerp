-- Migración 0221: «En espera» y cronómetro del mecánico en la orden de trabajo.
--
-- «En espera» NO es un estado nuevo: la orden sigue «en_progreso» (así todo lo que cuenta órdenes sin terminar la
-- sigue contando) con la marca de desde cuándo y por qué se pausó.
-- El cronómetro guarda desde cuándo está contando y de quién; al detenerse se convierte en horas de taller
-- (orden_trabajo_horas, 0216). Una persona cuenta tiempo en UNA orden a la vez: lo asegura el índice único.
-- La FK a usuarios apunta a una tabla con FORCE RLS: se abre la ventana NO FORCE (como en la 0216) y se cierra.

ALTER TABLE ordenes_trabajo NO FORCE ROW LEVEL SECURITY;
ALTER TABLE usuarios NO FORCE ROW LEVEL SECURITY;

ALTER TABLE ordenes_trabajo ADD COLUMN IF NOT EXISTS espera_desde TIMESTAMPTZ;
ALTER TABLE ordenes_trabajo ADD COLUMN IF NOT EXISTS espera_motivo VARCHAR(200);
ALTER TABLE ordenes_trabajo ADD COLUMN IF NOT EXISTS cronometro_desde TIMESTAMPTZ;
ALTER TABLE ordenes_trabajo ADD COLUMN IF NOT EXISTS cronometro_por UUID
  REFERENCES usuarios(id) ON DELETE SET NULL;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ordenes_trabajo_espera_check') THEN
    ALTER TABLE ordenes_trabajo ADD CONSTRAINT ordenes_trabajo_espera_check
      CHECK ((espera_desde IS NULL) = (espera_motivo IS NULL));
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_ordenes_trabajo_cronometro
  ON ordenes_trabajo (cronometro_por, tenant_id) WHERE cronometro_por IS NOT NULL;

ALTER TABLE ordenes_trabajo FORCE ROW LEVEL SECURITY;
ALTER TABLE usuarios FORCE ROW LEVEL SECURITY;
