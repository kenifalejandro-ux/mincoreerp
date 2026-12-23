-- Fatiga y somnolencia (#731, entrega A): el test de autoevaluación que el conductor llena antes de conducir
-- (formato FORM-SIG-SIC-22 de Cushuro). El resultado lo calcula el servidor con las respuestas: «apto»,
-- «no_conduce» (descanso, sueño, problemas personales o síntomas) o «evaluacion_medica» (medicamentos u otra molestia).
-- Las firmas viven en `firmas_registros` (tipos `fatiga` y `fatiga_revision`); aquí no hay columnas de firma.
CREATE TABLE IF NOT EXISTS fatiga_registros (
  id           SERIAL PRIMARY KEY,
  tenant_id    UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  usuario_id   UUID NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  -- La unidad que iba a conducir: opcional (la ofrece Flota o Mantenimiento) o escrita a mano.
  equipo_id    INTEGER REFERENCES equipos(id) ON DELETE SET NULL,
  activo_texto VARCHAR(120),
  formato      VARCHAR(30) NOT NULL DEFAULT 'FORM-SIG-SIC-22',
  licencia     VARCHAR(10) NOT NULL CHECK (licencia IN ('A-I', 'A-IIa', 'A-IIb', 'A-IIIa', 'A-IIIb')),
  -- Un arreglo de 8 elementos {respuesta: 'si'|'no', detalle?: texto}, en el orden del formato.
  respuestas   JSONB NOT NULL CHECK (jsonb_typeof(respuestas) = 'array' AND jsonb_array_length(respuestas) = 8),
  resultado    VARCHAR(20) NOT NULL CHECK (resultado IN ('apto', 'no_conduce', 'evaluacion_medica')),
  creado_en    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_fatiga_registros_reciente ON fatiga_registros (tenant_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_fatiga_registros_usuario
  ON fatiga_registros (tenant_id, usuario_id, creado_en DESC);
CREATE INDEX IF NOT EXISTS idx_fatiga_registros_equipo
  ON fatiga_registros (equipo_id) WHERE equipo_id IS NOT NULL;

ALTER TABLE fatiga_registros ENABLE ROW LEVEL SECURITY;
ALTER TABLE fatiga_registros FORCE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
     WHERE schemaname = 'public' AND tablename = 'fatiga_registros' AND policyname = 'tenant_isolation'
  ) THEN
    CREATE POLICY tenant_isolation ON fatiga_registros
      USING (tenant_id = current_setting('app.tenant_id')::uuid)
      WITH CHECK (tenant_id = current_setting('app.tenant_id')::uuid);
  END IF;
END $$;

-- Accesos de los perfiles que ya existen. Son filas inertes mientras la empresa no tenga el módulo (el acceso real
-- cruza `tenant_modulos`), y así quien ya existe no queda sin él el día que la plataforma lo encienda.
--   administrador y operador operan; lectura consulta; conductor y líderes de mina operan lo suyo (solo lo suyo lo
--   decide el servidor); el supervisor SSOMA consulta.
ALTER TABLE usuarios NO FORCE ROW LEVEL SECURITY;

INSERT INTO usuario_modulos (usuario_id, modulo, nivel)
SELECT u.id, 'fatiga'::modulo_erp,
       (CASE WHEN u.rol IN ('lectura', 'supervisor_ssoma') THEN 'consultas' ELSE 'operar' END)::nivel_modulo
  FROM usuarios u
 WHERE u.rol IN ('admin', 'operador', 'lectura', 'conductor_mina', 'leader_mina', 'leader_mina2',
                 'supervisor_ssoma')
ON CONFLICT (usuario_id, modulo) DO NOTHING;

ALTER TABLE usuarios FORCE ROW LEVEL SECURITY;
