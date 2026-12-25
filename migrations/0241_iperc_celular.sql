-- IPERC en el celular (#771): el conductor y el líder de mina llenan su IPERC desde «Mi jornada».
--   · `ipercs.origen`: de dónde salió ('oficina' el de escritorio de siempre, 'celular' el que llenó la persona).
--   · `ipercs.iniciado_en`: cuándo abrió el llenado el dispositivo (con `creado_en` da cuánto tardó: es parte de la prueba de
--     que lo llenó de verdad). Lo manda el celular; puede faltar.
--   · `iperc_items.comprendido`: la persona marcó «Comprendo y cumpliré» en ese peligro. El servidor no acepta un IPERC de
--     celular con un solo peligro sin marcar: no quedan huecos.
-- La firma del trabajador vive en `firmas_registros` (tipo `iperc`), como la de la fatiga y el checklist.
ALTER TABLE ipercs
  ADD COLUMN IF NOT EXISTS origen VARCHAR(10) NOT NULL DEFAULT 'oficina',
  ADD COLUMN IF NOT EXISTS iniciado_en TIMESTAMPTZ;

DO $$ BEGIN
  ALTER TABLE ipercs ADD CONSTRAINT ipercs_origen_check CHECK (origen IN ('oficina', 'celular'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE iperc_items ADD COLUMN IF NOT EXISTS comprendido BOOLEAN NOT NULL DEFAULT false;

-- Accesos: el conductor de mina ahora opera IPERC (lo suyo; «solo lo suyo» lo decide el servidor) y los líderes pasan de
-- «consultas» a «operar» para llenar el suyo (aprobar el de su gente lo siguen decidiendo las reglas de iperc.aprobacion.ts).
-- El supervisor SSOMA también pasa a «operar» IPERC: crea y aprueba las líneas base. No llena IPERC (la ruta no es suya).
ALTER TABLE usuarios NO FORCE ROW LEVEL SECURITY;

INSERT INTO usuario_modulos (usuario_id, modulo, nivel)
SELECT u.id, 'iperc'::modulo_erp, 'operar'::nivel_modulo
  FROM usuarios u
 WHERE u.rol = 'conductor_mina'
ON CONFLICT (usuario_id, modulo) DO NOTHING;

UPDATE usuario_modulos um
   SET nivel = 'operar'::nivel_modulo
  FROM usuarios u
 WHERE um.usuario_id = u.id AND um.modulo = 'iperc'::modulo_erp
   AND um.nivel = 'consultas'::nivel_modulo
   AND u.rol IN ('leader_mina', 'leader_mina2', 'supervisor_ssoma');

ALTER TABLE usuarios FORCE ROW LEVEL SECURITY;
