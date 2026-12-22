-- Supervisor SSOMA (#736): además de Checklists, ve en consulta las órdenes de trabajo (solo las que nacen de un
-- checklist, lo filtra el servidor) y el IPERC. Los supervisores que ya existen solo tienen Mantenimiento y
-- Checklists; esta migración les suma los dos módulos nuevos, en «consultas», y solo si su empresa los tiene.
-- Los supervisores nuevos los reciben al darlos de alta (perfilesDefaults.ts).
ALTER TABLE usuarios NO FORCE ROW LEVEL SECURITY;

INSERT INTO usuario_modulos (usuario_id, modulo, nivel)
SELECT u.id, m.modulo::modulo_erp, 'consultas'
  FROM usuarios u
 CROSS JOIN (VALUES ('ordenes_trabajo'), ('iperc')) AS m(modulo)
  JOIN tenant_modulos tm
    ON tm.tenant_id = u.tenant_id
   AND tm.modulo = m.modulo::modulo_erp
   AND tm.estado <> 'deshabilitado'
 WHERE u.rol = 'supervisor_ssoma'
   AND EXISTS (
     SELECT 1
       FROM usuario_modulos um
      WHERE um.usuario_id = u.id
        AND um.modulo = 'mantenimiento'
   )
ON CONFLICT (usuario_id, modulo) DO NOTHING;

ALTER TABLE usuarios FORCE ROW LEVEL SECURITY;
