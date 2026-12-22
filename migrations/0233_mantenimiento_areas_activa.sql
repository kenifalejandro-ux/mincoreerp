-- Áreas de Mantenimiento (#741): una área puede desactivarse. Una desactivada no se ofrece al elegir área en una
-- unidad o en una regla de alcance nueva, pero las unidades que ya la tienen la conservan y se siguen viendo.
-- Las áreas que ya existen quedan activas.
ALTER TABLE mantenimiento_areas ADD COLUMN IF NOT EXISTS activa BOOLEAN NOT NULL DEFAULT true;
