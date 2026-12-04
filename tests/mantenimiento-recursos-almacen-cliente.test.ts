/** tests/mantenimiento-recursos-almacen-cliente.test.ts
 *
 * M12 PR2: la lógica de la pantalla «Recursos conectados · Almacén» (recursosAlmacen.ts), sin React. Lo básico;
 * los ataques los agrega QA.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  avisoDeAlerta,
  cifrasDeAlmacen,
  irAAlmacen,
  notaDeTope,
  textoDeCifra,
  textoDelItem,
  textoDelServicio,
  unidadDeLinea,
  type RecursosDeAlmacen,
} from "../client/src/components/mantenimiento/recursosAlmacen";

const datos = (cambios: Partial<RecursosDeAlmacen> = {}): RecursosDeAlmacen => ({
  con_ordenes: true,
  alerta_activa: true,
  cifras: { en_ordenes_abiertas: 4, usados_sin_stock: 0, servicios_sin_kit_completo: 0 },
  lineas: [],
  total_lineas: 0,
  servicios: [],
  total_servicios: 0,
  ...cambios,
});

describe("cifras de Almacén", () => {
  it("salen en el orden de la maqueta y solo alarma lo que hay que revisar", () => {
    const c = cifrasDeAlmacen(
      datos({
        cifras: { en_ordenes_abiertas: 4, usados_sin_stock: 2, servicios_sin_kit_completo: 0 },
      })
    );
    expect(c.map((x) => x.id)).toEqual(["abiertas", "sin_stock", "sin_kit"]);
    expect(c.map((x) => x.tono)).toEqual(["normal", "alerta", "normal"]);
  });

  it("sin Órdenes de trabajo las cifras de las órdenes son «—», no cero", () => {
    const c = cifrasDeAlmacen(
      datos({
        con_ordenes: false,
        cifras: {
          en_ordenes_abiertas: null,
          usados_sin_stock: null,
          servicios_sin_kit_completo: 3,
        },
      })
    );
    expect(c.map((x) => textoDeCifra(x.valor))).toEqual(["—", "—", "3"]);
    // Un dato que falta no alarma; el kit sí es de este módulo.
    expect(c.map((x) => x.tono)).toEqual(["normal", "normal", "alerta"]);
    expect(textoDeCifra(0)).toBe("0");
  });
});

describe("textos de las listas", () => {
  it("la unidad de una orden: placa, texto libre o «Sin unidad»", () => {
    expect(unidadDeLinea({ placa_codigo: "ABC-123", activo_texto: "x" })).toBe("ABC-123");
    expect(unidadDeLinea({ placa_codigo: null, activo_texto: "Bomba del pozo" })).toBe(
      "Bomba del pozo"
    );
    expect(unidadDeLinea({ placa_codigo: null, activo_texto: null })).toBe("Sin unidad");
  });

  it("avisa cuando la lista llegó recortada, y solo entonces", () => {
    expect(notaDeTope(200, 340)).toBe("Mostrando 200 de 340");
    expect(notaDeTope(200, 200)).toBeNull();
    expect(notaDeTope(0, 0)).toBeNull();
  });

  it("un repuesto del kit: alcanza, no alcanza o ya no está en el catálogo", () => {
    const base = { codigo: "FIL-01", nombre: "Filtro", necesita: 2 };
    expect(textoDelItem({ ...base, hay: 5, falta: false })).toBe("FIL-01 × 2");
    expect(textoDelItem({ ...base, hay: 1, falta: true })).toBe("FIL-01 × 2 · hay 1");
    expect(textoDelItem({ ...base, nombre: null, hay: null, falta: true })).toBe(
      "FIL-01 × 2 · no está en el catálogo"
    );
  });

  it("el servicio dice su nivel y si está vencido o próximo", () => {
    expect(textoDelServicio({ estado: "vencido", nivel: 2 })).toBe("MP2 · vencido");
    expect(textoDelServicio({ estado: "proximo", nivel: 1 })).toBe("MP1 · próximo");
  });

  it("avisa de la alerta apagada, pero no con la alerta encendida", () => {
    expect(avisoDeAlerta(datos({ alerta_activa: true }))).toBeNull();
    expect(avisoDeAlerta(datos({ alerta_activa: false }))).toMatch(/apagada en Configuración/);
  });
});

describe("«Abrir en Almacén»", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("pide al App la pestaña del módulo Almacén (su id interno es «repuestos»)", () => {
    const eventos: CustomEvent[] = [];
    vi.stubGlobal("window", {
      dispatchEvent: (e: CustomEvent) => {
        eventos.push(e);
        return true;
      },
    });
    irAAlmacen();
    expect(eventos).toHaveLength(1);
    expect(eventos[0].type).toBe("mincore:ir-a-pestana");
    expect(eventos[0].detail).toBe("repuestos");
  });
});
