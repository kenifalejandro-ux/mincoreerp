/** src/modules/mantenimiento/mantenimiento.parada.ts
 *
 * Hasta cuándo estuvo parada la unidad por una orden (F5). Una orden completada que espera la conformidad del
 * jefe o la liberación del líder sigue parando la unidad: cuenta hasta ahora. Cuando ya se dieron, cuenta
 * hasta el último de esos pasos, no hasta la fecha de cierre. Sin esos pasos (o con la regla apagada, igual que
 * en `mantenimiento.estado.ts`) manda la fecha de cierre; sin cierre, ahora.
 *
 * Es un trozo de SQL para la tabla `ordenes_trabajo` con el alias dado; el tenant va en el parámetro dado. */
export const finDeParada = (alias: string, tenant: string) => `(
  CASE
    WHEN ${alias}.fecha_cierre IS NULL THEN now()
    WHEN ${alias}.requiere_conformidad AND ${alias}.conformidad_en IS NULL
         AND COALESCE((SELECT m.exige_conformidad FROM mantenimiento_config m
                        WHERE m.tenant_id = ${tenant}), false) THEN now()
    WHEN ${alias}.requiere_liberacion AND ${alias}.liberada_en IS NULL
         AND COALESCE((SELECT m.exige_liberacion FROM mantenimiento_config m
                        WHERE m.tenant_id = ${tenant}), false) THEN now()
    ELSE GREATEST(${alias}.fecha_cierre,
                  COALESCE(${alias}.conformidad_en, ${alias}.fecha_cierre),
                  COALESCE(${alias}.liberada_en, ${alias}.fecha_cierre))
  END)`;
