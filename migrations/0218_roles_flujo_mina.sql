-- Perfiles del flujo de mina (acuerdos con el cliente, 2026-12-08): «Conductor de mina», «Líder de mina»,
-- «Supervisor SSOMA» y «Jefe de mantenimiento». Mismo molde que 0105 y 0202: nacen sin módulos asignados y los
-- suma, uno a uno, cada entrega que les abra una pantalla. «Líder de mina» es UN solo perfil: a quiénes lidera
-- cada persona (por equipo, por turno, cruzado…) se configura aparte, no se codifica en el nombre del rol.
ALTER TYPE rol_usuario ADD VALUE IF NOT EXISTS 'conductor_mina';
ALTER TYPE rol_usuario ADD VALUE IF NOT EXISTS 'leader_mina';
ALTER TYPE rol_usuario ADD VALUE IF NOT EXISTS 'supervisor_ssoma';
ALTER TYPE rol_usuario ADD VALUE IF NOT EXISTS 'jefe_mantenimiento';
