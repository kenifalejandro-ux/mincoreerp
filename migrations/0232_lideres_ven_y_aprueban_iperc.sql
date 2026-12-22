-- Líderes de mina (#728): ven en consulta el IPERC de su gente y lo aprueban. Los líderes que ya existen solo tienen
-- Checklists, Órdenes de trabajo y Mantenimiento; esta migración les suma IPERC, en «consultas», y solo si su empresa
-- lo tiene. Los líderes nuevos lo reciben al darlos de alta (perfilesDefaults.ts).
ALTER TABLE usuarios NO FORCE ROW LEVEL SECURITY;

INSERT INTO usuario_modulos (usuario_id, modulo, nivel)
SELECT u.id, 'iperc'::modulo_erp, 'consultas'
  FROM usuarios u
  JOIN tenant_modulos tm
    ON tm.tenant_id = u.tenant_id
   AND tm.modulo = 'iperc'::modulo_erp
   AND tm.estado <> 'deshabilitado'
 WHERE u.rol IN ('leader_mina', 'leader_mina2')
   AND EXISTS (
     SELECT 1
       FROM usuario_modulos um
      WHERE um.usuario_id = u.id
        AND um.modulo = 'mantenimiento'
   )
ON CONFLICT (usuario_id, modulo) DO NOTHING;

ALTER TABLE usuarios FORCE ROW LEVEL SECURITY;
