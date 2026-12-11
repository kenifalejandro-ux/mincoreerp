// client/src/components/checklists/fotosDeFalla.ts
//
// Las fotos (opcionales) de las fallas de un checklist: se envían DESPUÉS de su checklist, identificadas por el
// código de este y la pregunta. Si el checklist quedó guardado en el equipo por falta de señal, sus fotos entran a
// la misma cola detrás de él: mandarlas directo podría llegar antes que el checklist y perderlas.
import { encolar } from "../../offline/offlineQueue";
import { usuarioActivo } from "../../offline/sesionOffline";
import { apiFetch } from "../../services/apiClient";

export interface FotoDeFalla {
  pregunta: string;
  archivo: File;
}

/** Las que siguen teniendo sentido: de preguntas que se responden «malo». */
export function fotosParaEnviar(
  preguntas: { id: number; descripcion: string }[],
  respuestas: Record<number, { estado: string } | undefined>,
  fotos: Record<number, File | undefined>
): FotoDeFalla[] {
  return preguntas.flatMap((p) => {
    const archivo = fotos[p.id];
    return archivo && respuestas[p.id]?.estado === "malo"
      ? [{ pregunta: p.descripcion, archivo }]
      : [];
  });
}

/** Devuelve las preguntas cuya foto el servidor rechazó (las que quedan en la cola no cuentan como rechazo). */
export async function enviarFotosDeFalla(
  checklistUuid: string,
  fotos: FotoDeFalla[],
  checklistEnCola: boolean
): Promise<string[]> {
  const url = `/api/erp/checklists/por-uuid/${checklistUuid}/fotos`;
  const rechazadas: string[] = [];
  for (const { pregunta, archivo } of fotos) {
    // Cada envío con su propio código: es la clave de la cola (con la del checklist lo pisaría).
    const codigo = crypto.randomUUID();
    if (checklistEnCola) {
      await encolar({
        clienteUuid: codigo,
        usuarioId: usuarioActivo(),
        moduloId: "checklists",
        url,
        metodo: "POST",
        formData: [
          { campo: "cliente_uuid", valor: codigo },
          { campo: "pregunta", valor: pregunta },
          { campo: "archivo", archivo, nombreArchivo: archivo.name },
        ],
        creadoEn: Date.now(),
        intentos: 0,
      }).catch(() => rechazadas.push(pregunta));
      continue;
    }
    const datos = new FormData();
    datos.append("cliente_uuid", codigo);
    datos.append("pregunta", pregunta);
    datos.append("archivo", archivo);
    try {
      const res = await apiFetch(url, { method: "POST", body: datos });
      if (!res.ok) rechazadas.push(pregunta);
    } catch {
      rechazadas.push(pregunta);
    }
  }
  return rechazadas;
}
