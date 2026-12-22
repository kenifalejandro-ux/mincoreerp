// client/src/components/iperc/aprobacionIperc.ts
//
// ¿Se le ofrecen a esta persona los botones «Aprobar» y «Rechazar» de un IPERC? Sin React, para probarlo. Espejo de
// src/modules/iperc/iperc.aprobacion.ts: el administrador (si puede escribir), los líderes y el supervisor SSOMA; estos
// dos nunca el IPERC que redactaron. El alcance de cada líder lo resuelve el servidor, que solo le entrega los suyos.
import { esLider } from "../../modules/rolesDeLider";

export function puedeAprobarIperc(
  usuario: { id: string; rol: string } | null | undefined,
  iperc: { estado: string; usuario_id?: string | null },
  puedeEscribir: boolean
): boolean {
  if (!usuario || iperc.estado !== "borrador") return false;
  if (usuario.rol === "admin") return puedeEscribir;
  if (esLider(usuario.rol) || usuario.rol === "supervisor_ssoma") {
    return iperc.usuario_id !== usuario.id;
  }
  return false;
}
