-- IPERC: lo que escribe quien lo aprueba (#771, PR 3a).
--
-- El formato FOR-SIG-SIC-013 de la mina tiene, junto a «SUPERVISOR QUE AUTORIZA LA TAREA O TRABAJO», un campo
-- «OBSERVACIÓN O RECOMENDACIÓN» y, en la tabla «Datos de los Supervisores», la «Medida correctiva». Quien aprueba puede
-- escribir las dos al aprobar (opcionales). Su firma no va aquí: es una fila de `firmas_registros` (tipo «iperc»), la
-- misma tabla donde firma quien lo llenó.
--
-- NULL = no escribió nada (y todos los IPERC anteriores). Solo se llenan al APROBAR; un IPERC rechazado no las guarda.
ALTER TABLE ipercs
  ADD COLUMN IF NOT EXISTS observacion_supervisor VARCHAR(500),
  ADD COLUMN IF NOT EXISTS medida_correctiva      VARCHAR(500);
