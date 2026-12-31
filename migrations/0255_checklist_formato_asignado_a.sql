-- 0255: «Asignado a» en los formatos de checklist (#833). Qué perfiles llenan cada formato: en el celular cada persona ve
-- solo los suyos. Vacío = lo llenan todos, así que lo ya cargado sigue igual. Los dos líderes de mina se guardan como
-- «leader_mina» (igual que en las tareas del IPERC, 0253).
-- `perfiles_en` dice cuándo cambió: un checklist llenado sin señal con la lista anterior se acepta y no se pierde.
ALTER TABLE checklist_plantillas
  ADD COLUMN IF NOT EXISTS perfiles TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS perfiles_en TIMESTAMPTZ;
