/** tests/fotos-de-falla-cliente.test.ts
 *
 * Qué fotos se envían al registrar un checklist (client/src/components/checklists/fotosDeFalla.ts): solo las de
 * preguntas que quedaron en «malo».
 */
import { describe, it, expect } from "vitest";

import { fotosParaEnviar } from "../client/src/components/checklists/fotosDeFalla";

const preguntas = [
  { id: 1, descripcion: "Frenos" },
  { id: 2, descripcion: "Luces" },
  { id: 3, descripcion: "Llantas" },
];
const foto = (nombre: string) => new File(["x"], nombre, { type: "image/jpeg" });

describe("fotos de las fallas al registrar", () => {
  it("solo las de preguntas en «malo»: si cambió a «bien», su foto no viaja", () => {
    const enviar = fotosParaEnviar(
      preguntas,
      { 1: { estado: "malo" }, 2: { estado: "bien" }, 3: { estado: "malo" } },
      { 1: foto("a.jpg"), 2: foto("b.jpg") }
    );
    expect(enviar.map((f) => [f.pregunta, f.archivo.name])).toEqual([["Frenos", "a.jpg"]]);
  });

  it("sin fotos no envía nada: es opcional", () => {
    expect(fotosParaEnviar(preguntas, { 1: { estado: "malo" } }, {})).toEqual([]);
  });
});
