-- Firmas digitales: credenciales WebAuthn, desafíos de un solo uso y
-- constancias inmutables de firma. La firma siempre queda ligada a la sesión
-- del perfil autenticado; no se acepta un usuario enviado por el cliente.

ALTER TABLE usuarios NO FORCE ROW LEVEL SECURITY;

CREATE TABLE firmas_credenciales (
  id                     BIGSERIAL PRIMARY KEY,
  tenant_id              UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  usuario_id             UUID NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  credential_id          TEXT NOT NULL,
  public_key             BYTEA NOT NULL,
  sign_count             BIGINT NOT NULL DEFAULT 0 CHECK (sign_count >= 0),
  transports             TEXT[] NOT NULL DEFAULT '{}'::text[],
  credential_device_type TEXT NOT NULL CHECK (credential_device_type IN ('singleDevice', 'multiDevice')),
  credential_backed_up   BOOLEAN NOT NULL DEFAULT false,
  creado_en              TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, credential_id)
);

CREATE INDEX idx_firmas_credenciales_usuario
  ON firmas_credenciales (tenant_id, usuario_id);

CREATE TABLE firmas_desafios (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  usuario_id   UUID NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  operacion    TEXT NOT NULL CHECK (operacion IN ('registro', 'firma')),
  challenge    TEXT NOT NULL,
  rp_id        TEXT NOT NULL,
  origin       TEXT NOT NULL,
  registro_tipo TEXT,
  registro_id   TEXT,
  vence_en     TIMESTAMPTZ NOT NULL,
  creado_en    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (
    (operacion = 'registro' AND registro_tipo IS NULL AND registro_id IS NULL)
    OR
    (operacion = 'firma' AND registro_tipo IS NOT NULL AND registro_id IS NOT NULL)
  )
);

CREATE INDEX idx_firmas_desafios_expiracion
  ON firmas_desafios (tenant_id, usuario_id, vence_en);

CREATE TABLE firmas_registros (
  id              BIGSERIAL PRIMARY KEY,
  tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  registro_tipo   TEXT NOT NULL CHECK (registro_tipo ~ '^[a-z][a-z0-9_]{0,63}$'),
  registro_id     TEXT NOT NULL CHECK (length(registro_id) BETWEEN 1 AND 128),
  usuario_id      UUID REFERENCES usuarios(id) ON DELETE SET NULL,
  usuario_nombre  TEXT NOT NULL,
  usuario_email   TEXT,
  firmado_en      TIMESTAMPTZ NOT NULL DEFAULT now(),
  metodo          TEXT NOT NULL CHECK (metodo IN ('webauthn', 'dibujada')),
  credential_id   TEXT,
  evidencia       JSONB NOT NULL,
  CHECK ((metodo = 'webauthn') = (credential_id IS NOT NULL)),
  UNIQUE (tenant_id, registro_tipo, registro_id, usuario_id)
);

CREATE INDEX idx_firmas_registros_referencia
  ON firmas_registros (tenant_id, registro_tipo, registro_id, firmado_en);

DO $$
DECLARE
  tabla TEXT;
BEGIN
  FOREACH tabla IN ARRAY ARRAY['firmas_credenciales', 'firmas_desafios', 'firmas_registros']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tabla);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', tabla);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I
         USING (tenant_id = current_setting(''app.tenant_id'')::uuid)
         WITH CHECK (tenant_id = current_setting(''app.tenant_id'')::uuid)',
      tabla
    );
  END LOOP;
END $$;

ALTER TABLE usuarios FORCE ROW LEVEL SECURITY;

-- Las empresas que ya tenían Mantenimiento reciben Firmas en el mismo estado.
INSERT INTO tenant_modulos (tenant_id, modulo, estado, rollout_porcentaje, version)
SELECT tenant_id, 'firmas'::modulo_erp, estado, rollout_porcentaje, version
  FROM tenant_modulos
 WHERE modulo = 'mantenimiento'
ON CONFLICT (tenant_id, modulo) DO NOTHING;

-- Habilita firmas para los perfiles ya existentes que deben usarlo. Los
-- perfiles de mina solo lo reciben si ya tienen Mantenimiento; otros roles
-- no ganan permisos de firma por esta migración.
ALTER TABLE usuarios NO FORCE ROW LEVEL SECURITY;

INSERT INTO usuario_modulos (usuario_id, modulo, nivel)
SELECT u.id, 'firmas'::modulo_erp, 'operar'
  FROM usuarios u
  JOIN tenant_modulos tm
    ON tm.tenant_id = u.tenant_id
   AND tm.modulo = 'firmas'
   AND tm.estado <> 'deshabilitado'
 WHERE u.rol IN ('admin', 'operador')
    OR (
      u.rol IN ('leader_mina', 'supervisor_ssoma')
      AND EXISTS (
        SELECT 1
          FROM usuario_modulos um
         WHERE um.usuario_id = u.id
           AND um.modulo = 'mantenimiento'
      )
    )
ON CONFLICT (usuario_id, modulo) DO NOTHING;

ALTER TABLE usuarios FORCE ROW LEVEL SECURITY;
