-- La hora de lo que se llena sin señal (fatiga, checklist e IPERC).
--
-- Hasta ahora `creado_en` era la hora en que el registro LLEGABA al servidor: lo llenado a las 06:10 en la mina, sin señal,
-- quedaba con las 09:40. Desde aquí `creado_en` es cuándo se LLENÓ (la que usan las listas, los PDF, el resumen y la jornada)
-- y `recibido_en` es cuándo llegó. NULL = se envió en el momento, con señal: las dos horas son la misma.
--
-- Solo agrega una columna vacía: no reescribe filas ni cambia las que ya existen. En checklists e ipercs, que están
-- particionadas, PostgreSQL la agrega también a cada partición.
ALTER TABLE fatiga_registros ADD COLUMN IF NOT EXISTS recibido_en TIMESTAMPTZ;
ALTER TABLE checklists       ADD COLUMN IF NOT EXISTS recibido_en TIMESTAMPTZ;
ALTER TABLE ipercs           ADD COLUMN IF NOT EXISTS recibido_en TIMESTAMPTZ;
