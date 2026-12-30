-- 0251: «Usar lo de la última vez» (#836). SSOMA lo enciende por tarea (línea base): en esas, el conductor puede
-- reutilizar lo que registró la vez anterior. Apagado, se llena todo, como hasta ahora.
ALTER TABLE iperc_lineas_base ADD COLUMN IF NOT EXISTS usar_ultima BOOLEAN NOT NULL DEFAULT false;
