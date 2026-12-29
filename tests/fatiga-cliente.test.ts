/** tests/fatiga-cliente.test.ts
 *
 * El test de fatiga del celular (#748), la parte sin pantalla. El celular lleva su propia copia de las preguntas y de
 * la regla (se llena sin señal); aquí se comprueba que sea IDÉNTICA a la del servidor, además de cómo queda la
 * jornada del día y que el envío entra a la cola offline.
 */
import { describe, it, expect } from "vitest";

import { avisosDelCentro } from "../client/src/components/mantenimiento/centroDeMantenimiento";
import {
  consultaDeFatiga,
  estadoDeRevision,
  SIN_FILTROS_DE_FATIGA,
} from "../client/src/components/mantenimiento/fatigaMantenimiento";
import type { ResumenMantenimiento } from "../client/src/components/mantenimiento/mantenimientoApi";
import {
  esSeccion,
  gruposDelMenu,
  puedeAbrirSeccion,
} from "../client/src/components/mantenimiento/menuMantenimiento";
import { leerRuta, rutaDe } from "../client/src/components/mantenimiento/rutaMantenimiento";
import {
  avanzaSola,
  estadoDeLaFatiga,
  fatigasDelEquipo,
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

describe("lo que ve el líder de su equipo", () => {
  const ahora = new Date("2026-12-23T15:00:00Z");
  const hoy = "2026-12-23T13:00:00Z";
  const f = (extra: object) => ({
    id: 1,
    resultado: "apto" as const,
    creado_en: hoy,
    usuario_id: "u1",
    usuario_nombre: "Ana",
    revisa: "lider" as const,
    revision: null,
    ...extra,
  });

  it("las alertas son lo último de cada persona hoy, sin contar lo del propio líder", () => {
    const lista = [
      f({ id: 1, resultado: "no_conduce", creado_en: "2026-12-23T12:00:00Z" }),
      f({ id: 2, usuario_id: "u2", usuario_nombre: "Beto", resultado: "evaluacion_medica" }),
      f({ id: 3, usuario_id: "yo", usuario_nombre: "Yo", resultado: "no_conduce" }),
      // Ana repitió el test y salió apta: ya no es alerta.
      f({ id: 4, resultado: "apto", creado_en: "2026-12-23T14:00:00Z" }),
    ];
    const { alertasDeHoy } = fatigasDelEquipo(lista, "yo", ahora);
    expect(alertasDeHoy.map((a) => a.usuario_nombre)).toEqual(["Beto"]);
  });

  it("por firmar: lo de su gente que revisa un líder y todavía no tiene revisión", () => {
    const lista = [
      f({ id: 1 }),
      f({ id: 2, revision: { firmado_en: hoy, por_nombre: "Otro líder" } }),
      f({ id: 3, usuario_id: "yo", usuario_nombre: "Yo", revisa: "ssoma" }),
      f({ id: 4, usuario_id: "u9", revisa: "ssoma" }),
    ];
    expect(fatigasDelEquipo(lista, "yo", ahora).porFirmar.map((x) => x.id)).toEqual([1]);
  });
});

describe("Fatiga en el escritorio", () => {
  it("pide solo lo que se filtró", () => {
    expect(consultaDeFatiga(SIN_FILTROS_DE_FATIGA, null)).toBe("?pageSize=25");
    expect(
      Object.fromEntries(
        new URLSearchParams(
          consultaDeFatiga({ ...SIN_FILTROS_DE_FATIGA, resultado: "alerta", sinRevision: true }, 40)
        )
      )
    ).toEqual({ pageSize: "25", resultado: "alerta", revision: "pendiente", cursor: "40" });
  });

  it("dice quién falta por revisar según de quién es la fatiga", () => {
    expect(estadoDeRevision({ revisa: "lider", revision: null })).toEqual({
      dada: false,
      texto: "Pendiente del líder",
    });
    expect(estadoDeRevision({ revisa: "ssoma", revision: null }).texto).toBe("Pendiente de SSOMA");
    expect(
      estadoDeRevision({
        revisa: "ssoma",
        revision: { firmado_en: "2026-12-23T10:00:00Z", por_nombre: "Ing. Rojas" },
      })
    ).toEqual({ dada: true, texto: "Revisó Ing. Rojas" });
  });

  it("la sección existe en la dirección y en el menú de SSOMA y del líder (#776)", () => {
    expect(rutaDe({ seccion: "fatiga" })).toBe("/mantenimiento/fatiga");
    expect(leerRuta("/mantenimiento/fatiga")).toEqual({ seccion: "fatiga" });
    expect(esSeccion("fatiga")).toBe(true);
    expect(puedeAbrirSeccion("supervisor_ssoma", "fatiga")).toBe(true);
    expect(puedeAbrirSeccion("leader_mina", "fatiga")).toBe(true);
    const conModulo = { modulosPermitidos: ["fatiga", "mantenimiento"], rol: "supervisor_ssoma" };
    const entradas = gruposDelMenu(conModulo).flatMap((g) => g.entradas.map((e) => e.id));
    expect(entradas).toContain("fatiga");
    const sinModulo = { modulosPermitidos: ["mantenimiento"], rol: "supervisor_ssoma" };
    expect(gruposDelMenu(sinModulo).flatMap((g) => g.entradas.map((e) => e.id))).not.toContain(
      "fatiga"
    );
  });

  it("el Centro avisa de quién no conduce y de lo que falta revisar, y lleva a la lista filtrada", () => {
    const nada = { total: 0, casos: [] };
    const resumen = {
      sin_area: 0,
      por_importar: 0,
      ordenes: null,
      checklists: null,
      fatiga: {
        no_conducen_hoy: {
          total: 2,
          casos: [
            { id: 1, persona: "Ana", resultado: "no_conduce" },
            { id: 2, persona: "Beto", resultado: "evaluacion_medica" },
          ],
        },
        sin_revision: { total: 1, casos: [{ id: 1, persona: "Ana", resultado: "no_conduce" }] },
      },
    } as unknown as ResumenMantenimiento;
    const avisos = avisosDelCentro(resumen);
    expect(avisos.map((a) => a.id)).toEqual(["fatiga-no-conducen", "fatiga-sin-revision"]);
    expect(avisos[0]).toMatchObject({
      tono: "red",
      titulo: "2 personas sin conducir hoy por fatiga",
      detalle: "Ana (no conduce); Beto (evaluación médica)",
      destino: { seccion: "fatiga", filtros: { resultado: "alerta" } },
    });
    expect(avisos[1].destino).toEqual({ seccion: "fatiga", filtros: { sinRevision: true } });
    expect(
      avisosDelCentro({ ...resumen, fatiga: { no_conducen_hoy: nada, sin_revision: nada } })
    ).toEqual([]);
  });
});

describe("avanzaSola (#769)", () => {
  it("Sí o No pasa solo a la siguiente en las preguntas sin detalle", () => {
    for (const i of [0, 1, 3, 4, 6]) {
      expect(avanzaSola(i, "si")).toBe(true);
      expect(avanzaSola(i, "no")).toBe(true);
    }
  });

  it("el «Sí» de medicamentos o molestia pide el detalle: no avanza solo; el «No» sí", () => {
    for (const i of [2, 5]) {
      expect(avanzaSola(i, "si")).toBe(false);
      expect(avanzaSola(i, "no")).toBe(true);
    }
  });

  it("la última no avanza sola: pide «Revisar»", () => {
    const ultima = PREGUNTAS_DE_FATIGA.length - 1;
    expect(avanzaSola(ultima, "si")).toBe(false);
    expect(avanzaSola(ultima, "no")).toBe(false);
  });
});
