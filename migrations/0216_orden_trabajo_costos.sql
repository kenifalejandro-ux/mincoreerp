-- ═══════════════════════════════════════════════════════════════════════════
-- Migración: horas de taller y servicios externos de una orden de trabajo (M14, costos)
--
-- Con los repuestos de la orden (0214, que ya traen precio) forman el costo de la orden.
--   orden_trabajo_horas      horas de taller: quién (opcional, un usuario de la empresa), qué día y cuántas.
--                            Se valorizan con la tarifa por hora de Mantenimiento (otra entrega); aquí solo se
--                            anotan. No es la hora perdida de D3 (creación → cierre): es trabajo del mecánico.
--   orden_trabajo_servicios  trabajos de terceros: qué fue, el proveedor escrito a mano (opcional) y el monto en
--                            soles. Sin FK a Proveedores: ningún módulo exige a otro.
--
-- Son datos de la orden: su dueño es `ordenes_trabajo`. Aditiva e idempotente. La FK a la orden y a usuarios
-- apunta a tablas con FORCE RLS: se abre la ventana NO FORCE (como en la 0214) y se cierra al final.
-- ═══════════════════════════════════════════════════════════════════════════

ALTER TABLE ordenes_trabajo NO FORCE ROW LEVEL SECURITY;
ALTER TABLE usuarios NO FORCE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS orden_trabajo_horas (
  id               BIGSERIAL PRIMARY KEY,
  tenant_id        UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  orden_trabajo_id INTEGER NOT NULL REFERENCES ordenes_trabajo(id) ON DELETE CASCADE,
  mecanico_id      UUID REFERENCES usuarios(id) ON DELETE SET NULL,
  fecha            DATE NOT NULL,
  horas            NUMERIC(4,2) NOT NULL CHECK (horas > 0 AND horas <= 24),
  nota             VARCHAR(200),
  creado_en        TIMESTAMPTZ NOT NULL DEFAULT now(),
  creado_por       UUID REFERENCES usuarios(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS orden_trabajo_servicios (
  id               BIGSERIAL PRIMARY KEY,
  tenant_id        UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  orden_trabajo_id INTEGER NOT NULL REFERENCES ordenes_trabajo(id) ON DELETE CASCADE,
  descripcion      VARCHAR(200) NOT NULL CHECK (btrim(descripcion) <> ''),
  proveedor        VARCHAR(150),
  monto            NUMERIC(12,2) NOT NULL CHECK (monto >= 0),
  creado_en        TIMESTAMPTZ NOT NULL DEFAULT now(),
  creado_por       UUID REFERENCES usuarios(id) ON DELETE SET NULL
);

-- Cubren el filtro de RLS, «las líneas de esta orden» y cada FK.
CREATE INDEX IF NOT EXISTS idx_orden_trabajo_horas_orden
  ON orden_trabajo_horas (orden_trabajo_id, id);
CREATE INDEX IF NOT EXISTS idx_orden_trabajo_horas_tenant
  ON orden_trabajo_horas (tenant_id, orden_trabajo_id);
CREATE INDEX IF NOT EXISTS idx_orden_trabajo_horas_mecanico
  ON orden_trabajo_horas (mecanico_id) WHERE mecanico_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_orden_trabajo_horas_creado_por
  ON orden_trabajo_horas (creado_por) WHERE creado_por IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_orden_trabajo_servicios_orden
  ON orden_trabajo_servicios (orden_trabajo_id, id);
CREATE INDEX IF NOT EXISTS idx_orden_trabajo_servicios_tenant
  ON orden_trabajo_servicios (tenant_id, orden_trabajo_id);
CREATE INDEX IF NOT EXISTS idx_orden_trabajo_servicios_creado_por
  ON orden_trabajo_servicios (creado_por) WHERE creado_por IS NOT NULL;

ALTER TABLE orden_trabajo_horas ENABLE ROW LEVEL SECURITY;
ALTER TABLE orden_trabajo_horas FORCE ROW LEVEL SECURITY;
ALTER TABLE orden_trabajo_servicios ENABLE ROW LEVEL SECURITY;
ALTER TABLE orden_trabajo_servicios FORCE ROW LEVEL SECURITY;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['orden_trabajo_horas', 'orden_trabajo_servicios'] LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = t AND policyname = 'tenant_isolation'
    ) THEN
      EXECUTE format(
        'CREATE POLICY tenant_isolation ON %I
           USING (tenant_id = current_setting(''app.tenant_id'')::uuid)
           WITH CHECK (tenant_id = current_setting(''app.tenant_id'')::uuid)', t);
    END IF;
  END LOOP;
END $$;

ALTER TABLE ordenes_trabajo FORCE ROW LEVEL SECURITY;
ALTER TABLE usuarios FORCE ROW LEVEL SECURITY;
