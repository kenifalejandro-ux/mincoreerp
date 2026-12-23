/** tests/fatiga-cliente.test.ts
 *
 * El test de fatiga del celular (#748), la parte sin pantalla. El celular lleva su propia copia de las preguntas y de
 * la regla (se llena sin señal); aquí se comprueba que sea IDÉNTICA a la del servidor, además de cómo queda la
 * jornada del día y que el envío entra a la cola offline.
 */
import { describe, it, expect } from "vitest";

import {
  estadoDeLaFatiga,
  faltaEnLaPregunta,
  LICENCIAS,
  PREGUNTAS_DE_FATIGA,
  puedeEmpezarElChecklist,
  resultadoDeFatiga,
  type RespuestaEscrita,
} from "../client/src/components/jornada/fatigaDeLaJornada";
import {
  LICENCIAS as LICENCIAS_SERVIDOR,
  PREGUNTAS_DE_FATIGA as PREGUNTAS_SERVIDOR,
  resultadoDeFatiga as resultadoServidor,
} from "../src/modules/fatiga/fatiga.formato";
import { moduloParaEncolar } from "../client/src/offline/rutasOffline";

describe("copia del celular = servidor", () => {
  it("las preguntas y las licencias son las mismas", () => {
    expect(PREGUNTAS_DE_FATIGA).toEqual(PREGUNTAS_SERVIDOR);
    expect([...LICENCIAS]).toEqual([...LICENCIAS_SERVIDOR]);
  });

  it("el resultado coincide con el del servidor en las 256 combinaciones de respuestas", () => {
    for (let n = 0; n < 256; n++) {
      const respuestas: RespuestaEscrita[] = PREGUNTAS_DE_FATIGA.map((_, i) => ({
        respuesta: (n >> i) & 1 ? "si" : "no",
        detalle: "x",
      }));
      expect(resultadoDeFatiga(respuestas), String(n)).toBe(resultadoServidor(respuestas));
    }
  });
});

describe("qué falta para pasar de pregunta", () => {
  it("pide responder y, en medicamentos y molestias, decir cuál", () => {
    expect(faltaEnLaPregunta(0, undefined)).toBe("Elige Sí o No.");
    expect(faltaEnLaPregunta(0, { respuesta: "si" })).toBeNull();
    expect(faltaEnLaPregunta(2, { respuesta: "no" })).toBeNull();
    expect(faltaEnLaPregunta(2, { respuesta: "si" })).toBe("Escribe cuál.");
    expect(faltaEnLaPregunta(2, { respuesta: "si", detalle: "  " })).toBe("Escribe cuál.");
    expect(faltaEnLaPregunta(2, { respuesta: "si", detalle: "Paracetamol" })).toBeNull();
    expect(faltaEnLaPregunta(5, { respuesta: "si" })).toBe("Escribe cuál.");
    // El detalle de la 8 es opcional.
    expect(faltaEnLaPregunta(7, { respuesta: "si" })).toBeNull();
  });
});

describe("cómo queda la jornada", () => {
  const ahora = new Date("2026-12-23T15:00:00Z");
  const hoy = "2026-12-23T13:00:00Z";
  const ayer = "2026-12-22T13:00:00Z";

  it("sin fatiga de hoy está pendiente", () => {
    expect(estadoDeLaFatiga([], ahora)).toMatchObject({ resultado: null, texto: "Pendiente" });
    expect(estadoDeLaFatiga([{ resultado: "apto", creado_en: ayer }], ahora).resultado).toBeNull();
  });

  it("cuenta la más reciente de hoy", () => {
    const lista = [
      { resultado: "no_conduce" as const, creado_en: "2026-12-23T12:00:00Z" },
      { resultado: "apto" as const, creado_en: hoy },
    ];
    expect(estadoDeLaFatiga(lista, ahora)).toMatchObject({ resultado: "apto", color: "g" });
    expect(estadoDeLaFatiga([{ resultado: "no_conduce", creado_en: hoy }], ahora)).toMatchObject({
      resultado: "no_conduce",
      color: "r",
      texto: "No conduces hoy",
    });
    expect(
      estadoDeLaFatiga([{ resultado: "evaluacion_medica", creado_en: hoy }], ahora)
    ).toMatchObject({ resultado: "evaluacion_medica", color: "a" });
  });

  it("el checklist solo se habilita después de una fatiga apta; sin el módulo o sin lista, no se bloquea", () => {
    expect(puedeEmpezarElChecklist(false, [], ahora)).toBe(true);
    expect(puedeEmpezarElChecklist(true, null, ahora)).toBe(true);
    expect(puedeEmpezarElChecklist(true, [], ahora)).toBe(false);
    expect(puedeEmpezarElChecklist(true, [{ resultado: "apto", creado_en: hoy }], ahora)).toBe(
      true
    );
    expect(
      puedeEmpezarElChecklist(true, [{ resultado: "evaluacion_medica", creado_en: hoy }], ahora)
    ).toBe(false);
  });
});

describe("sin señal", () => {
  it("el envío de la fatiga entra a la cola offline", () => {
    expect(moduloParaEncolar("/api/erp/fatiga", "POST")).toBe("fatiga");
    expect(moduloParaEncolar("/api/erp/fatiga?x=1", "POST")).toBe("fatiga");
    // Las lecturas no se encolan.
    expect(moduloParaEncolar("/api/erp/fatiga", "GET")).toBeNull();
  });
});
