/** tests/mantenimiento-recursos-iperc-cliente.test.ts
 *
 * M12 PR3: la lógica de la pantalla «Recursos conectados · Seguridad · IPERC» (recursosIperc.ts), sin React. Lo
 * básico; los ataques los agrega QA.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  cifrasDeIperc,
  detalleDelIperc,
  estadoDeOrden,
  insigniaDeIperc,
  irAIperc,
  notaDeTope,
  textoDeCifra,
  textoDeLaRegla,
  unidadDeOrden,
  type CifrasDeIperc,
} from "../client/src/components/mantenimiento/recursosIperc";

const cifras = (c: Partial<CifrasDeIperc> = {}): CifrasDeIperc => ({
  autorizados: 0,
  pendientes: 0,
  sin_autorizacion: 0,
  ...c,
});

describe("cifras de IPERC", () => {
  it("salen en el orden de la maqueta; lo pendiente es grave solo si la regla bloquea", () => {
    const c = (bloquea: boolean) =>
      cifrasDeIperc({
        regla_bloquea: bloquea,
        cifras: cifras({ autorizados: 5, pendientes: 2, sin_autorizacion: 1 }),
      });
    expect(c(true).map((x) => x.id)).toEqual(["autorizado", "pendiente", "sin_autorizacion"]);
    expect(c(true).map((x) => x.tono)).toEqual(["bueno", "grave", "alerta"]);
    expect(c(false).map((x) => x.tono)).toEqual(["bueno", "alerta", "alerta"]);
    expect(c(true)[1].nota).toBe("No pueden iniciar");
    expect(c(false)[1].nota).toBe("Se recomienda llenarlo");
  });

  it("un cero no alarma y un dato que falta se ve «—», no cero", () => {
    const ceros = cifrasDeIperc({ regla_bloquea: true, cifras: cifras() });
    expect(ceros.map((x) => x.tono)).toEqual(["normal", "normal", "normal"]);
    expect(textoDeCifra(null)).toBe("—");
    expect(textoDeCifra(0)).toBe("0");
    const sin = cifrasDeIperc({
      regla_bloquea: true,
      cifras: { autorizados: null, pendientes: null, sin_autorizacion: null },
    });
    expect(sin.map((x) => x.tono)).toEqual(["normal", "normal", "normal"]);
  });
});

describe("estado de cada orden", () => {
  it("autorizado, sin autorización (iniciada o terminada) y pendiente según la regla", () => {
    expect(estadoDeOrden({ estado: "autorizado", orden_estado: "en_progreso" }, true).texto).toBe(
      "Autorizado"
    );
    expect(
      estadoDeOrden({ estado: "sin_autorizacion", orden_estado: "en_progreso" }, true).texto
    ).toBe("Iniciada sin autorización");
    expect(
      estadoDeOrden({ estado: "sin_autorizacion", orden_estado: "completada" }, true).texto
    ).toBe("Terminada sin autorización");
    expect(estadoDeOrden({ estado: "pendiente", orden_estado: "abierta" }, true).texto).toBe(
      "Pendiente: bloquea el inicio"
    );
    expect(estadoDeOrden({ estado: "pendiente", orden_estado: "abierta" }, false).texto).toBe(
      "Pendiente: solo recomendado"
    );
  });

  it("el IPERC enlazado se nombra con su estado; sin enlace, nada", () => {
    expect(detalleDelIperc({ iperc_id: 12, iperc_estado: "borrador" })).toBe(
      "IPERC #12 · borrador"
    );
    expect(detalleDelIperc({ iperc_id: 12, iperc_estado: null })).toBe("IPERC #12");
    expect(detalleDelIperc({ iperc_id: null, iperc_estado: null })).toBeNull();
  });

  it("la unidad: placa, texto libre o «Sin unidad»", () => {
    expect(unidadDeOrden({ placa_codigo: "ABC-123", activo_texto: "x" })).toBe("ABC-123");
    expect(unidadDeOrden({ placa_codigo: null, activo_texto: "Horno 4" })).toBe("Horno 4");
    expect(unidadDeOrden({ placa_codigo: null, activo_texto: null })).toBe("Sin unidad");
  });
});

describe("textos y recorte", () => {
  it("dice la regla de Configuración en una frase", () => {
    expect(textoDeLaRegla(true)).toBe("Regla: no se inicia sin IPERC autorizado");
    expect(textoDeLaRegla(false)).toBe("Regla apagada: el IPERC es recomendado");
  });

  it("avisa cuando la lista llegó recortada, y solo entonces", () => {
    expect(notaDeTope(200, 340)).toBe("Mostrando 200 de 340");
    expect(notaDeTope(200, 200)).toBeNull();
    expect(notaDeTope(0, 0)).toBeNull();
  });
});

describe("insignia del menú", () => {
  it("solo sale si hay órdenes sin autorización; sin resumen o sin Órdenes no hay número", () => {
    expect(insigniaDeIperc({ con_ordenes: true, cifras: cifras({ sin_autorizacion: 3 }) })).toBe(3);
    expect(insigniaDeIperc({ con_ordenes: true, cifras: cifras() })).toBeNull();
    expect(
      insigniaDeIperc({
        con_ordenes: false,
        cifras: { autorizados: null, pendientes: null, sin_autorizacion: null },
      })
    ).toBeNull();
    expect(insigniaDeIperc(null)).toBeNull();
  });
});

describe("«Abrir en IPERC»", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("pide al App la pestaña del módulo IPERC", () => {
    const eventos: CustomEvent[] = [];
    vi.stubGlobal("window", {
      dispatchEvent: (e: CustomEvent) => {
        eventos.push(e);
        return true;
      },
    });
    irAIperc();
    expect(eventos).toHaveLength(1);
    expect(eventos[0].type).toBe("mincore:ir-a-pestana");
    expect(eventos[0].detail).toBe("iperc");
  });
});
