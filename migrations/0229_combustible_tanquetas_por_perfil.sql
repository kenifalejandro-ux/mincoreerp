-- ═══════════════════════════════════════════════════════════════════
-- Migración: quién usa tanquetas, por empresa y por perfil
--
-- Cushuro usa tanquetas solo en los volquetes que entran a mina y en la
-- maquinaria pesada de la cantera: sus conductores de ruta cargan en grifos
-- y no deben ver «Tanquetas». Otras empresas sí pueden usarlas con sus
-- conductores de ruta. Por eso es un interruptor por empresa y por perfil
-- (decisión de Kenif, 2026-12-17), no una regla fija en el código.
--
-- Valores por defecto (los que pidió Kenif):
--   conductor de ruta  → apagado
--   conductor de mina  → encendido
--   operario           → encendido
--
-- Van en `combustible_config` (ya tiene RLS por empresa y la clave por
-- tenant). Una empresa sin fila usa estos mismos valores: el código los
-- resuelve con COALESCE, igual que el resto de la configuración, sin sembrar
-- una fila por empresa.
--
-- Esta migración solo guarda los interruptores. Aplicarlos a las rutas y a
-- las pantallas va en los PR siguientes, así que por sí sola no cambia lo que
-- ve nadie.
-- ═══════════════════════════════════════════════════════════════════

ALTER TABLE combustible_config
  ADD COLUMN IF NOT EXISTS tanquetas_conductor_ruta BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS tanquetas_conductor_mina BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS tanquetas_operario BOOLEAN NOT NULL DEFAULT true;

COMMENT ON COLUMN combustible_config.tanquetas_conductor_ruta IS
  'true: el conductor de ruta tiene la pestaña Tanquetas (Mi tanqueta y carga desde tanqueta). Por defecto false: carga en grifos.';
COMMENT ON COLUMN combustible_config.tanquetas_conductor_mina IS
  'true: el conductor de mina tiene la pestaña Tanquetas. Por defecto true.';
COMMENT ON COLUMN combustible_config.tanquetas_operario IS
  'true: el operario (maquinaria pesada) tiene la pestaña Tanquetas. Por defecto true.';
