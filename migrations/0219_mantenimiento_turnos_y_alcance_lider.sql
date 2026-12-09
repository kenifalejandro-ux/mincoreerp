-- ═══════════════════════════════════════════════════════════════════════════
-- Migración: turnos del personal y alcance del líder, del ecosistema «Gestión de mantenimiento»
-- (F2b-1a, acuerdos con el cliente del 2026-12-08)
--
-- Cada empresa reparte a sus conductores entre sus líderes de una forma distinta: cada líder con su equipo, un
-- líder por turno, cruzado… Por eso NADA de esto va fijo en el código ni en el nombre del rol:
--
--   mantenimiento_turnos          la lista de turnos de la empresa (A, B, Noche… los que use cada una).
--   mantenimiento_usuario_datos   UNA fila por persona con lo que solo Mantenimiento necesita saber de ella: su
--                                 turno. Es una extensión de `usuarios` (mismo patrón que
--                                 `mantenimiento_equipo_datos` lo es de `equipos`): la tabla base no se entera.
--   mantenimiento_leader_alcance  A QUIÉNES lidera cada líder, una fila por regla. Cada regla elige UNA de
--                                 cuatro formas: una persona, un turno, una unidad o un área entera (el bloque
--                                 «Mina» es simplemente una área). Varias reglas a la vez arman el cruzado y
--                                 las demás variantes.
--
-- Las tres llevan RLS por empresa y cuelgan de `tenants`. Una regla desaparece con lo que apunta (la persona, el
-- turno, la unidad o el área); los servicios no dejan quitar un turno o un área que todavía se usa.
-- ═══════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS mantenimiento_turnos (
  id          BIGSERIAL PRIMARY KEY,
  tenant_id   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  nombre      VARCHAR(40) NOT NULL CHECK (length(trim(nombre)) > 0),
  creado_en   TIMESTAMPTZ NOT NULL DEFAULT now(),
  creado_por  UUID REFERENCES usuarios(id) ON DELETE SET NULL
);

-- Sin dos turnos con el mismo nombre en la empresa (sin mirar mayúsculas ni espacios de los bordes).
CREATE UNIQUE INDEX IF NOT EXISTS idx_mantenimiento_turnos_nombre
  ON mantenimiento_turnos (tenant_id, lower(trim(nombre)));
CREATE INDEX IF NOT EXISTS idx_mantenimiento_turnos_creado_por
  ON mantenimiento_turnos (creado_por) WHERE creado_por IS NOT NULL;

CREATE TABLE IF NOT EXISTS mantenimiento_usuario_datos (
  id               BIGSERIAL PRIMARY KEY,
  tenant_id        UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  usuario_id       UUID NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  -- Opcional. Si el turno se borra la persona queda sin turno, no desaparece.
  turno_id         BIGINT REFERENCES mantenimiento_turnos(id) ON DELETE SET NULL,
  actualizado_en   TIMESTAMPTZ NOT NULL DEFAULT now(),
  actualizado_por  UUID REFERENCES usuarios(id) ON DELETE SET NULL,
  UNIQUE (tenant_id, usuario_id)
);

CREATE INDEX IF NOT EXISTS idx_mantenimiento_usuario_datos_usuario
  ON mantenimiento_usuario_datos (usuario_id);
CREATE INDEX IF NOT EXISTS idx_mantenimiento_usuario_datos_turno
  ON mantenimiento_usuario_datos (turno_id) WHERE turno_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_mantenimiento_usuario_datos_actualizado_por
  ON mantenimiento_usuario_datos (actualizado_por) WHERE actualizado_por IS NOT NULL;

CREATE TABLE IF NOT EXISTS mantenimiento_leader_alcance (
  id          BIGSERIAL PRIMARY KEY,
  tenant_id   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  leader_id   UUID NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  tipo        VARCHAR(10) NOT NULL CHECK (tipo IN ('persona', 'turno', 'unidad', 'area')),
  -- Exactamente UNA de las cuatro columnas, la que dice `tipo`.
  persona_id  UUID REFERENCES usuarios(id) ON DELETE CASCADE,
  turno_id    BIGINT REFERENCES mantenimiento_turnos(id) ON DELETE CASCADE,
  equipo_id   INTEGER REFERENCES equipos(id) ON DELETE CASCADE,
  area_id     BIGINT REFERENCES mantenimiento_areas(id) ON DELETE CASCADE,
  creado_en   TIMESTAMPTZ NOT NULL DEFAULT now(),
  creado_por  UUID REFERENCES usuarios(id) ON DELETE SET NULL,
  CONSTRAINT mantenimiento_leader_alcance_un_destino CHECK (
    (tipo = 'persona' AND persona_id IS NOT NULL AND turno_id IS NULL AND equipo_id IS NULL AND area_id IS NULL)
    OR (tipo = 'turno' AND turno_id IS NOT NULL AND persona_id IS NULL AND equipo_id IS NULL AND area_id IS NULL)
    OR (tipo = 'unidad' AND equipo_id IS NOT NULL AND persona_id IS NULL AND turno_id IS NULL AND area_id IS NULL)
    OR (tipo = 'area' AND area_id IS NOT NULL AND persona_id IS NULL AND turno_id IS NULL AND equipo_id IS NULL)
  )
);

-- Una misma regla no se repite para el mismo líder.
CREATE UNIQUE INDEX IF NOT EXISTS idx_mantenimiento_leader_alcance_persona
  ON mantenimiento_leader_alcance (tenant_id, leader_id, persona_id) WHERE tipo = 'persona';
CREATE UNIQUE INDEX IF NOT EXISTS idx_mantenimiento_leader_alcance_turno
  ON mantenimiento_leader_alcance (tenant_id, leader_id, turno_id) WHERE tipo = 'turno';
CREATE UNIQUE INDEX IF NOT EXISTS idx_mantenimiento_leader_alcance_unidad
  ON mantenimiento_leader_alcance (tenant_id, leader_id, equipo_id) WHERE tipo = 'unidad';
CREATE UNIQUE INDEX IF NOT EXISTS idx_mantenimiento_leader_alcance_area
  ON mantenimiento_leader_alcance (tenant_id, leader_id, area_id) WHERE tipo = 'area';

-- Un índice por clave foránea: borrar el destino no puede recorrer la tabla entera.
CREATE INDEX IF NOT EXISTS idx_mantenimiento_leader_alcance_leader
  ON mantenimiento_leader_alcance (leader_id);
CREATE INDEX IF NOT EXISTS idx_mantenimiento_leader_alcance_creado_por
  ON mantenimiento_leader_alcance (creado_por) WHERE creado_por IS NOT NULL;

ALTER TABLE mantenimiento_turnos ENABLE ROW LEVEL SECURITY;
ALTER TABLE mantenimiento_turnos FORCE ROW LEVEL SECURITY;
ALTER TABLE mantenimiento_usuario_datos ENABLE ROW LEVEL SECURITY;
ALTER TABLE mantenimiento_usuario_datos FORCE ROW LEVEL SECURITY;
ALTER TABLE mantenimiento_leader_alcance ENABLE ROW LEVEL SECURITY;
ALTER TABLE mantenimiento_leader_alcance FORCE ROW LEVEL SECURITY;

DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['mantenimiento_turnos', 'mantenimiento_usuario_datos', 'mantenimiento_leader_alcance']
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = t AND policyname = 'tenant_isolation'
    ) THEN
      EXECUTE format(
        'CREATE POLICY tenant_isolation ON %I
           USING (tenant_id = current_setting(''app.tenant_id'')::uuid)
           WITH CHECK (tenant_id = current_setting(''app.tenant_id'')::uuid)',
        t
      );
    END IF;
  END LOOP;
END $$;
