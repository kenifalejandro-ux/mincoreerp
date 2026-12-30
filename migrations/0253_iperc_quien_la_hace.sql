-- 0253: «Asignado a» (#832). Qué perfiles hacen cada tarea (línea base): en el celular cada persona ve solo las suyas.
-- Vacío = la hacen todos, así que lo ya cargado sigue igual. Los dos líderes de mina se guardan como «leader_mina».
-- `perfiles_en` dice cuándo cambió: un IPERC llenado sin señal con la lista anterior se acepta y no se pierde.
ALTER TABLE iperc_lineas_base
  ADD COLUMN IF NOT EXISTS perfiles TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS perfiles_en TIMESTAMPTZ;
