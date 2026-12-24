-- Fatiga: la marca de «esta no es la unidad asignada» (#764). Es el mismo campo que ya tienen los checklists
-- (`aviso_registro`, 0207): un texto que el servidor arma al guardar el test y que líder, SSOMA y oficina ven
-- resaltado en sus listas. Vacío cuando la unidad es la asignada al conductor.
ALTER TABLE fatiga_registros
  ADD COLUMN IF NOT EXISTS aviso_registro VARCHAR(600);
