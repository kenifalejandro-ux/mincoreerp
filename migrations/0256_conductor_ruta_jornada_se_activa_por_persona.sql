-- Conductor de ruta con «Mi jornada» (#811): a los que ya existen se la activa el administrador, persona por persona.
-- Los que se crearon antes de los permisos por perfil (0089) pudieron quedar con Checklists y Fatiga guardados: hasta
-- hoy no se veían, porque el perfil no los incluía, y al incluirlos les aparecerían solos. Se quitan esas filas, que no
-- le daban acceso a nadie. No toca a otros perfiles ni otros módulos.
ALTER TABLE usuarios NO FORCE ROW LEVEL SECURITY;

DELETE FROM usuario_modulos um
 USING usuarios u
 WHERE u.id = um.usuario_id
   AND u.rol = 'conductor_ruta'
   AND um.modulo IN ('checklists', 'fatiga');

ALTER TABLE usuarios FORCE ROW LEVEL SECURITY;
