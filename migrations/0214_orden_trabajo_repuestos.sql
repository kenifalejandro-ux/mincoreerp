-- ═══════════════════════════════════════════════════════════════════════════
-- Migración: repuestos usados en una orden de trabajo (E5-11)
--
-- Una línea por repuesto que se usó (o se piensa usar) en una orden:
--   repuesto_id      el repuesto del catálogo de Almacén; NULL si es texto libre (no está en el catálogo, o la
--                    empresa no tiene Almacén). SIN FK a propósito: `repuestos_movimientos` ya apunta a la orden y
--                    una FK de vuelta cierra un ciclo que el respaldo no puede ordenar; la existencia se valida
--                    en la aplicación (igual que `iperc_id` en la orden) y el respaldo SÍ remapea el id.
--   descripcion      el nombre tal como se vio al anotar (código · nombre) o el texto libre: queda aunque el
--                    repuesto se borre o cambie de nombre después.
--   cantidad         unidades usadas.
--   precio_unitario  NULL = sin precio todavía. Lo escrito a mano manda; si no, al completar la orden se fija el
--                    precio de ESE día (el del catálogo, si lo tiene); un 0 del catálogo cuenta como «sin precio».
--   estado           anotado (del catálogo, aún sin salida) · texto_libre · descontado (salió del stock) ·
--                    sin_stock (se usó pero no había: queda pendiente de conciliar) · anulado.
--   movimiento_id    la salida de stock que dejó, si la dejó (sin FK, por lo mismo).
--
-- Esta entrega solo anota: nada cambia el stock todavía. Aditiva e idempotente. La FK a la orden y a usuarios
-- apunta a tablas con FORCE RLS: se abre la ventana NO FORCE (como en la 0213) y se cierra al final.
-- ═══════════════════════════════════════════════════════════════════════════

ALTER TABLE ordenes_trabajo NO FORCE ROW LEVEL SECURITY;
ALTER TABLE usuarios NO FORCE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS orden_trabajo_repuestos (
  id               BIGSERIAL PRIMARY KEY,
  tenant_id        UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  orden_trabajo_id INTEGER NOT NULL REFERENCES ordenes_trabajo(id) ON DELETE CASCADE,
  repuesto_id      INTEGER,
  descripcion      VARCHAR(200) NOT NULL CHECK (btrim(descripcion) <> ''),
  cantidad         INTEGER NOT NULL CHECK (cantidad BETWEEN 1 AND 100000),
  precio_unitario  NUMERIC(12,2) CHECK (precio_unitario IS NULL OR precio_unitario >= 0),
  estado           VARCHAR(12) NOT NULL DEFAULT 'anotado'
                   CHECK (estado IN ('anotado', 'texto_libre', 'descontado', 'sin_stock', 'anulado')),
  movimiento_id    BIGINT,
  creado_en        TIMESTAMPTZ NOT NULL DEFAULT now(),
  creado_por       UUID REFERENCES usuarios(id) ON DELETE SET NULL,
  -- Una línea del catálogo trae su repuesto; una de texto libre, no.
  CONSTRAINT orden_trabajo_repuestos_origen CHECK (
    (repuesto_id IS NULL AND estado IN ('texto_libre', 'anulado'))
    OR (repuesto_id IS NOT NULL AND estado <> 'texto_libre')
  )
);

-- Cubre el filtro de RLS, «las líneas de esta orden» y la FK a la orden en el mismo índice.
CREATE INDEX IF NOT EXISTS idx_orden_trabajo_repuestos_orden
  ON orden_trabajo_repuestos (orden_trabajo_id, id);
CREATE INDEX IF NOT EXISTS idx_orden_trabajo_repuestos_tenant
  ON orden_trabajo_repuestos (tenant_id, orden_trabajo_id);
CREATE INDEX IF NOT EXISTS idx_orden_trabajo_repuestos_creado_por
  ON orden_trabajo_repuestos (creado_por) WHERE creado_por IS NOT NULL;

ALTER TABLE orden_trabajo_repuestos ENABLE ROW LEVEL SECURITY;
ALTER TABLE orden_trabajo_repuestos FORCE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'orden_trabajo_repuestos' AND policyname = 'tenant_isolation'
  ) THEN
    CREATE POLICY tenant_isolation ON orden_trabajo_repuestos
      USING (tenant_id = current_setting('app.tenant_id')::uuid)
      WITH CHECK (tenant_id = current_setting('app.tenant_id')::uuid);
  END IF;
END $$;

ALTER TABLE ordenes_trabajo FORCE ROW LEVEL SECURITY;
ALTER TABLE usuarios FORCE ROW LEVEL SECURITY;
