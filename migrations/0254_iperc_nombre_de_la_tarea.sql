-- 0254: el nombre de la tarea queda guardado en cada IPERC (#832). Hasta ahora se leía de la línea base; como ahora se
-- puede corregir, un IPERC ya firmado cambiaría en su PDF. NULL = de antes: vale el de la línea base, y al corregirla se
-- les fija el que tenían.
ALTER TABLE ipercs ADD COLUMN IF NOT EXISTS linea_base_proceso TEXT;
