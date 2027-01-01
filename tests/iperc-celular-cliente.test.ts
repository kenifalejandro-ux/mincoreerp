// El IPERC del celular (#771), la parte sin pantalla: cuándo se puede enviar y qué se manda.
import { describe, it, expect } from "vitest";

import {
  GRUPO_PETAR,
  GRUPOS_SIEMPRE,
  gruposAResponder,
  type Verificacion,
} from "../client/src/components/iperc/formatoSic013";
import {
  DATOS_VACIOS,
  cuerpoDelIperc,
  estadoDelIperc,
  textoDelBorrador,
  faltanPorResponder,
  puedeEnviarIperc,
  type TareaParaLlenar,
} from "../client/src/components/iperc/ipercCelular";
import {
  confirmarLosDemas,
  grupoConfirmado,
  losQueAplican,
  tocarConcepto,
} from "../client/src/components/iperc/llenadoPorBloques";

const tarea: TareaParaLlenar = {
  id: 7,
  proceso_actividad: "Carguío y transporte",
  area_frente: "Cantera",
  items: [
    {
      id: 1,
      etapa_actividad: "Carguío",
      peligro: "Caída de rocas",
      riesgo: "Golpe",
      medidas_control: "Casco",
      ranking_inicial: 5,
      banda_inicial: "A",
      ranking_residual: 17,
      banda_residual: "B",
    },
    {
      id: 2,
      etapa_actividad: "Transporte",
      peligro: "Vía resbaladiza",
      riesgo: "Vuelco",
      medidas_control: "Velocidad",
      ranking_inicial: 14,
      banda_inicial: "M",
      ranking_residual: 24,
      banda_residual: "B",
    },
  ],
};

const DATOS = {
  ...DATOS_VACIOS,
  lugar: "Cantera",
  clasificacion: "rutinaria" as const,
  requierePetar: false,
};

/** Todas las verificaciones que siempre se responden, en Sí (las líneas «Otros:» son opcionales: no van). */
const TODO_SI = Object.fromEntries(
  gruposAResponder(false).map((g) => [
    g.id,
    Object.fromEntries(g.conceptos.filter((c) => !c.abierto).map((c) => [c.id, true])),
  ])
);

describe("puedeEnviarIperc", () => {
  it("solo con tarea, cabecera, TODOS los peligros y TODAS las verificaciones: sin huecos", () => {
    const ok = { 1: true, 2: true };
    expect(puedeEnviarIperc(tarea, DATOS, ok, TODO_SI)).toBe(true);
    expect(puedeEnviarIperc(tarea, DATOS, { 1: true }, TODO_SI)).toBe(false);
    expect(puedeEnviarIperc(tarea, DATOS, { 1: true, 2: false }, TODO_SI)).toBe(false);
    expect(puedeEnviarIperc(tarea, { ...DATOS, lugar: "  " }, ok, TODO_SI)).toBe(false);
    expect(puedeEnviarIperc(tarea, { ...DATOS, clasificacion: "" }, ok, TODO_SI)).toBe(false);
    expect(puedeEnviarIperc(tarea, { ...DATOS, requierePetar: null }, ok, TODO_SI)).toBe(false);
    expect(puedeEnviarIperc(null, DATOS, {}, TODO_SI)).toBe(false);
    expect(puedeEnviarIperc({ ...tarea, items: [] }, DATOS, {}, TODO_SI)).toBe(false);
  });

  it("una verificación sin responder apaga el envío; un No es una respuesta", () => {
    const ok = { 1: true, 2: true };
    expect(puedeEnviarIperc(tarea, DATOS, ok, {})).toBe(false);
    expect(
      puedeEnviarIperc(tarea, DATOS, ok, { ...TODO_SI, epp: { ...TODO_SI.epp, casco: false } })
    ).toBe(true);
    const sinCasco = { ...TODO_SI, epp: { ...TODO_SI.epp } };
    delete sinCasco.epp.casco;
    expect(puedeEnviarIperc(tarea, DATOS, ok, sinCasco)).toBe(false);
  });

  it("si requiere PETAR, también hay que responder cuáles", () => {
    const ok = { 1: true, 2: true };
    const conPetar = { ...DATOS, requierePetar: true };
    expect(puedeEnviarIperc(tarea, conPetar, ok, TODO_SI)).toBe(false);
    const petar = Object.fromEntries(
      GRUPO_PETAR.conceptos.filter((c) => !c.abierto).map((c) => [c.id, false])
    );
    expect(puedeEnviarIperc(tarea, conPetar, ok, { ...TODO_SI, petar })).toBe(true);
  });

  it("«Otros:» escrito pide su Sí/No; en blanco no estorba", () => {
    const ok = { 1: true, 2: true };
    expect(puedeEnviarIperc(tarea, DATOS, ok, TODO_SI, { orden_limpieza: "   " })).toBe(true);
    expect(puedeEnviarIperc(tarea, DATOS, ok, TODO_SI, { orden_limpieza: "Luz" })).toBe(false);
    const conRespuesta = {
      ...TODO_SI,
      orden_limpieza: { ...TODO_SI.orden_limpieza, otros: false },
    };
    expect(puedeEnviarIperc(tarea, DATOS, ok, conRespuesta, { orden_limpieza: "Luz" })).toBe(true);
  });

  it("cuenta los peligros que faltan", () => {
    expect(faltanPorResponder(tarea, {})).toBe(2);
    expect(faltanPorResponder(tarea, { 2: true })).toBe(1);
    expect(faltanPorResponder(tarea, { 1: true, 2: true })).toBe(0);
  });
});

describe("cuerpoDelIperc", () => {
  it("manda ids y respuestas, no los textos: el servidor copia los de la línea base", () => {
    const c = cuerpoDelIperc(
      tarea,
      { ...DATOS, lugar: " Cantera Norte ", pets: " PETS-12 ", equipos: "" },
      { 1: true, 2: true },
      TODO_SI,
      "uuid-1",
      "2026-12-24T12:00:00.000Z"
    );
    expect(c).toEqual({
      cliente_uuid: "uuid-1",
      origen: "celular",
      tipo: "continuo",
      // el ÁREA sale de la línea base; el LUGAR es lo que escribió la persona
      area_frente: "Cantera",
      lugar: "Cantera Norte",
      clasificacion: "rutinaria",
      pets: "PETS-12",
      requiere_petar: false,
      orden_trabajo: undefined,
      equipos_usados: undefined,
      herramientas_usadas: undefined,
      materiales_usados: undefined,
      verificacion: TODO_SI,
      verificacion_otros: {},
      linea_base_id: 7,
      perfiles_vistos_en: null,
      iniciado_en: "2026-12-24T12:00:00.000Z",
      items: [
        { linea_base_item_id: 1, comprendido: true },
        { linea_base_item_id: 2, comprendido: true },
      ],
    });
  });

  it("si no lleva PETAR, las respuestas de ese grupo no viajan aunque se hayan tocado", () => {
    const c = cuerpoDelIperc(
      tarea,
      DATOS,
      { 1: true, 2: true },
      { ...TODO_SI, petar: { altura: true } },
      "u",
      "2026-12-24T12:00:00.000Z"
    );
    expect(Object.keys(c.verificacion)).not.toContain("petar");
  });

  it("manda lo escrito en «Otros:» sin espacios de más, y no manda las líneas en blanco ni las de PETAR si no aplica", () => {
    const c = cuerpoDelIperc(
      tarea,
      DATOS,
      { 1: true, 2: true },
      TODO_SI,
      "u",
      "2026-12-24T12:00:00.000Z",
      { orden_limpieza: "  Luz del pasadizo ", herramientas_equipos: "  ", petar: "Techo" }
    );
    expect(c.verificacion_otros).toEqual({ orden_limpieza: "Luz del pasadizo" });
  });

  it("sin área en la línea base, el lugar hace de área", () => {
    const c = cuerpoDelIperc(
      { ...tarea, area_frente: null },
      DATOS,
      { 1: true },
      TODO_SI,
      "u",
      "2026-12-24T12:00:00.000Z"
    );
    expect(c.area_frente).toBe("Cantera");
  });

  it("un peligro sin marcar viaja como no comprendido (el servidor lo rechaza)", () => {
    const c = cuerpoDelIperc(tarea, DATOS, { 1: true }, TODO_SI, "u", "2026-12-24T12:00:00.000Z");
    expect(c.items[1].comprendido).toBe(false);
  });
});

describe("estadoDelIperc", () => {
  it("en la laptop un IPERC firmado dice «Por aprobar», no «borrador»", () => {
    const i = {
      estado: "borrador",
      origen: "celular",
      firmada_en: "2026-12-24T12:00:00Z",
    } as const;
    expect(textoDelBorrador(i, true)).toBe("Por aprobar");
    expect(textoDelBorrador({ ...i, firmada_en: null }, true)).toBe("Falta su firma");
    // Sin el módulo de firmas, o llenado en oficina, nadie le pide esa firma.
    expect(textoDelBorrador({ ...i, firmada_en: null }, false)).toBe("Por aprobar");
    expect(textoDelBorrador({ ...i, firmada_en: null, origen: "oficina" }, true)).toBe(
      "Por aprobar"
    );
    expect(textoDelBorrador({ ...i, salida: "no_sale" }, true)).toBe("Por corregir");
    expect(textoDelBorrador({ ...i, estado: "aprobado" }, true)).toBeUndefined();
  });

  it("firma pendiente, esperando aprobación, aprobado y rechazado", () => {
    expect(estadoDelIperc({ estado: "borrador", firmada_en: null }).texto).toBe("Falta tu firma");
    expect(estadoDelIperc({ estado: "borrador", firmada_en: "2026-12-24T12:00:00Z" }).texto).toBe(
      "Esperando aprobación"
    );
    expect(estadoDelIperc({ estado: "aprobado", firmada_en: "2026-12-24T12:00:00Z" })).toEqual({
      texto: "Aprobado",
      color: "g",
    });
    expect(estadoDelIperc({ estado: "rechazado", firmada_en: null }).color).toBe("r");
  });
});

describe("el llenado corto del conductor de mina", () => {
  const grupo = (id: string) => GRUPOS_SIEMPRE.find((g) => g.id === id)!;
  const riesgos = grupo("riesgos_criticos");
  const epp = grupo("epp");
  const SI_NO = {
    orden_limpieza: TODO_SI.orden_limpieza,
    herramientas_equipos: TODO_SI.herramientas_equipos,
  };

  it("tocar no responde lo que no tocó: hasta pasar de pantalla no se puede enviar", () => {
    let v: Verificacion = tocarConcepto(SI_NO, riesgos, "equipos_moviles_pesados");
    v = confirmarLosDemas(tocarConcepto(v, epp, "casco"), epp);
    expect(v.riesgos_criticos).toEqual({ equipos_moviles_pesados: true });
    expect(grupoConfirmado(v, riesgos)).toBe(false);
    expect(puedeEnviarIperc(tarea, DATOS, { 1: true, 2: true }, v)).toBe(false);

    v = confirmarLosDemas(v, riesgos);
    expect(grupoConfirmado(v, riesgos)).toBe(true);
    expect(puedeEnviarIperc(tarea, DATOS, { 1: true, 2: true }, v)).toBe(true);
  });

  it("al confirmar, cada concepto del formato queda con su Sí o su No", () => {
    const v = confirmarLosDemas(tocarConcepto({}, epp, "guantes"), epp);
    expect(Object.keys(v.epp)).toHaveLength(15);
    expect(Object.entries(v.epp).filter(([, sí]) => sí)).toEqual([["guantes", true]]);
    expect(losQueAplican(v, epp).map((c) => c.texto)).toEqual(["Guantes"]);
  });

  it("desmarcar antes de confirmar vuelve a «sin responder»; después de confirmar es un No", () => {
    const antes = tocarConcepto(tocarConcepto({}, epp, "casco"), epp, "casco");
    expect(antes.epp).toEqual({});
    const despues = tocarConcepto(
      confirmarLosDemas(tocarConcepto({}, epp, "casco"), epp),
      epp,
      "casco"
    );
    expect(despues.epp.casco).toBe(false);
    expect(grupoConfirmado(despues, epp)).toBe(true);
  });
});
