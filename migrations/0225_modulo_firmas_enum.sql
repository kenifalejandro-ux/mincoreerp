-- El valor del enum se agrega aparte: Postgres no permite usarlo en datos
-- dentro de la misma migración. Las tablas y accesos están en 0226.
ALTER TYPE modulo_erp ADD VALUE IF NOT EXISTS 'firmas';
