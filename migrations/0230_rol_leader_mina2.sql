-- Segundo perfil de líder de mina (acuerdo con Kenif, 2026-12-21): «Líder de mina 2». Tiene los mismos permisos
-- que `leader_mina`; la diferencia es solo que son dos perfiles separados (cada empresa decide cuál usa y a
-- quiénes lidera cada persona, en el alcance del líder).
-- Agregar un valor al tipo no cambia a ningún usuario existente.
ALTER TYPE rol_usuario ADD VALUE IF NOT EXISTS 'leader_mina2';
