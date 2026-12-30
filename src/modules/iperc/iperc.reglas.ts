// src/modules/iperc/iperc.reglas.ts
//
// Las reglas de salida que cada empresa cambió (#817). Guardar reemplaza la lista entera: lo que vuelve a lo de fábrica
// desaparece de la tabla.
import type { PoolClient } from "pg";

import { soloLoCambiado, type ReglasDeSalida, type Salida } from "./salida";

export async function leerReglasDeSalida(
  client: PoolClient,
  tenantId: string
): Promise<Record<string, Salida>> {
  const r = await client.query<{ clave: string; resultado: Salida }>(
    "SELECT clave, resultado FROM iperc_reglas_salida WHERE tenant_id = $1",
    [tenantId]
  );
  return soloLoCambiado(Object.fromEntries(r.rows.map((f) => [f.clave, f.resultado])));
}

export async function guardarReglasDeSalida(
  client: PoolClient,
  tenantId: string,
  usuarioId: string,
  reglas: ReglasDeSalida
): Promise<Record<string, Salida>> {
  await client.query("DELETE FROM iperc_reglas_salida WHERE tenant_id = $1", [tenantId]);
  for (const [clave, resultado] of Object.entries(soloLoCambiado(reglas))) {
    await client.query(
      `INSERT INTO iperc_reglas_salida (tenant_id, clave, resultado, actualizado_por)
       VALUES ($1, $2, $3, $4)`,
      [tenantId, clave, resultado, usuarioId]
    );
  }
  return leerReglasDeSalida(client, tenantId);
}
