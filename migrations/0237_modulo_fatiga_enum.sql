-- El valor del enum se agrega aparte: Postgres no permite usarlo en datos dentro de la misma migración.
-- La tabla y los accesos están en 0238.
ALTER TYPE modulo_erp ADD VALUE IF NOT EXISTS 'fatiga';
