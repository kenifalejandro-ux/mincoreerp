/** src/server/services/unidadAsignada.service.ts
 *
 * La unidad que Equipos le tiene asignada a una persona (por su DNI, la misma lógica de Viajes y de «Despacho
 * grifo») y el aviso cuando lo que llena NO es esa unidad (#764). Lo leen Fatiga y Checklists, y los módulos no se
 * importan entre sí, por eso vive aquí.
 *
 * El aviso es un texto en el registro, no una notificación: el líder, SSOMA y oficina lo ven resaltado en sus
 * listas, igual que el resto de avisos del checklist (`aviso_registro`). Dos casos:
 *   · la unidad elegida no es la asignada (con el motivo, si lo escribió);
 *   · la persona escribió una unidad que no está registrada: oficina tiene que crearla en el maestro. Solo para
 *     quienes llenan desde «Mi jornada» (conductor de mina y líderes): el «Activo o lugar» que escribe la oficina
 *     en el escritorio («Horno 4») no es una unidad por crear.
 * Sin unidad asignada y con una unidad registrada elegida no hay nada que avisar.
 */
import type { PoolClient } from "pg";

import { ROLES_DE_LIDER } from "../shared/utils/rolesDeLider";

export interface UnidadAsignada {
  equipo_id: number;
  placa_codigo: string;
}

/** La unidad vigente de la persona, o null si no tiene (o no tiene DNI para buscarla). */
export async function unidadAsignadaDelUsuario(
  client: PoolClient,
  tenantId: string,
  usuarioId: string
): Promise<UnidadAsignada | null> {
  const r = await client.query<UnidadAsignada>(
    `SELECT e.id::int AS equipo_id, COALESCE(e.placa_codigo, e.codigo_interno) AS placa_codigo
       FROM usuarios u
       JOIN equipos e ON e.tenant_id = u.tenant_id AND e.activo
                     AND btrim(e.conductor_dni) = btrim(u.dni)
      WHERE u.tenant_id = $1 AND u.id = $2 AND btrim(COALESCE(u.dni, '')) <> ''
      ORDER BY e.id
      LIMIT 1`,
    [tenantId, usuarioId]
  );
  return r.rows[0] ?? null;
}

/** Las unidades vigentes de estas personas (misma regla). Una persona con dos unidades a su nombre suma las dos. */
export async function unidadesAsignadasA(
  client: PoolClient,
  tenantId: string,
  usuarioIds: readonly string[]
): Promise<number[]> {
  if (usuarioIds.length === 0) return [];
  const r = await client.query<{ id: number }>(
    `SELECT DISTINCT e.id::int AS id
       FROM usuarios u
       JOIN equipos e ON e.tenant_id = u.tenant_id AND e.activo
                     AND btrim(e.conductor_dni) = btrim(u.dni)
      WHERE u.tenant_id = $1 AND u.id = ANY($2::uuid[]) AND btrim(COALESCE(u.dni, '')) <> ''`,
    [tenantId, usuarioIds]
  );
  return r.rows.map((f) => f.id);
}

/** Quienes llenan desde «Mi jornada»: a ellos se les pide una unidad y se avisa si no existe. */
const ROLES_DE_MI_JORNADA: readonly string[] = [
  "conductor_mina",
  "conductor_ruta",
  ...ROLES_DE_LIDER,
];

/** El texto del aviso para lo que se está guardando, o null si no hay nada que avisar. */
export async function avisoDeUnidad(
  client: PoolClient,
  tenantId: string,
  usuarioId: string,
  elegida: { equipoId?: number | null; activoTexto?: string | null; motivo?: string | null }
): Promise<string | null> {
  const motivo = elegida.motivo?.trim();
  if (elegida.equipoId == null) {
    // Sin unidad registrada: solo es noticia si escribió una (un lugar como «Horno 4» también cae aquí).
    const texto = elegida.activoTexto?.trim();
    if (!texto) return null;
    const rol = await client.query<{ rol: string }>(
      `SELECT rol FROM usuarios WHERE tenant_id = $1 AND id = $2`,
      [tenantId, usuarioId]
    );
    if (!ROLES_DE_MI_JORNADA.includes(rol.rows[0]?.rol ?? "")) return null;
    return `Unidad sin registrar: «${texto}». Oficina debe crearla en el maestro de unidades.${
      motivo ? ` Motivo: ${motivo}.` : ""
    }`.slice(0, 600);
  }
  const asignada = await unidadAsignadaDelUsuario(client, tenantId, usuarioId);
  if (!asignada || asignada.equipo_id === elegida.equipoId) return null;
  return `Unidad distinta a la asignada (${asignada.placa_codigo}).${
    motivo ? ` Motivo: ${motivo}.` : ""
  }`.slice(0, 600);
}
