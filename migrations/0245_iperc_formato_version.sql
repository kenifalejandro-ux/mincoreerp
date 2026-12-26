-- IPERC: la versión del formato con la que se llenó (#771, PR 2c).
--
-- El formato FOR-SIG-SIC-013 de la mina tiene versión (hoy 2.0, del 10/01/2025) y la mina la puede cambiar. Cada IPERC
-- guarda con cuál se llenó para reimprimirse idéntico años después, aunque la mina publique otra versión: la evaluación
-- 5×5 y las verificaciones ya se guardan con sus ids estables, y esta columna dice con qué hoja se imprimen.
--
-- NULL = IPERC anterior al formato de dos caras (la evaluación 4×4 de antes, sin cabecera ni verificaciones): se sigue
-- imprimiendo con el resumen de siempre. No se rellena: no se puede afirmar con qué formato se llenó.
ALTER TABLE ipercs
  ADD COLUMN IF NOT EXISTS formato_version VARCHAR(40);
