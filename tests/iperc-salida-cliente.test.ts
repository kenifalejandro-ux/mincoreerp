// ¿El conductor de mina puede empezar la tarea? (#803), la parte sin pantalla: la regla y lo que lee en su IPERC.
import { describe, it, expect } from "vitest";

import * as cliente from "../client/src/components/iperc/salida";
import {
  HORAS_VIGENTE,
  avisoDeSalida,
  idsVigentes,
} from "../client/src/components/iperc/avisoDeSalida";
import { estadoDelIperc } from "../client/src/components/iperc/ipercCelular";
import { GRUPOS_SIEMPRE } from "../src/modules/iperc/formatoSic013";
import * as servidor from "../src/modules/iperc/salida";

const BAJO = [{ peligro: "Caída de rocas", banda_residual: "B" }];
const BIEN = {
  riesgos_criticos: { equipos_moviles_pesados: true, trabajos_altura: false },
  orden_limpieza: { tachos_basura: false, pisos_sin_charcos: false },
  herramientas_equipos: { en_perfecto_estado: true, cinta_inspeccion: false },
};
const con = (grupo: string, id: string, v: boolean) => ({
  ...BIEN,
  [grupo]: { ...(BIEN as Record<string, object>)[grupo], [id]: v },
});

describe("calcularSalida", () => {
  it("el celular y el servidor responden lo mismo con cada respuesta del formato", () => {
    expect(cliente.PIDEN_CONFIRMACION).toEqual(servidor.PIDEN_CONFIRMACION);
    for (const g of GRUPOS_SIEMPRE) {
      for (const c of g.conceptos) {
        for (const v of [true, false]) {
          for (const petar of [true, false]) {
            const args = [con(g.id, c.id, v), petar, BAJO] as const;
            expect(cliente.calcularSalida(...args)).toEqual(servidor.calcularSalida(...args));
          }
        }
      }
    }
  });

  it("los riesgos que piden confirmación son del formato, con su mismo nombre", () => {
    const riesgos = GRUPOS_SIEMPRE.find((g) => g.id === "riesgos_criticos")!.conceptos;
    for (const [id, texto] of Object.entries(servidor.PIDEN_CONFIRMACION)) {
      expect(riesgos.find((c) => c.id === id)?.texto).toBe(texto);
    }
  });

  it("sale: equipos pesados, tachos o charcos no lo hacen esperar", () => {
    expect(servidor.calcularSalida(BIEN, false, BAJO)).toEqual({ salida: "sale", motivos: [] });
    const medio = [{ peligro: "Polvo", banda_residual: "M" }];
    expect(servidor.calcularSalida(BIEN, false, medio).salida).toBe("sale");
  });

  it("espera: un riesgo delicado o PETAR, con cada motivo", () => {
    expect(
      servidor.calcularSalida(con("riesgos_criticos", "trabajos_altura", true), true, BAJO)
    ).toEqual({ salida: "espera", motivos: ["Trabajos en altura", "La tarea requiere PETAR"] });
  });

  it("no sale: residual ALTO o herramientas en mal estado, aunque también haya algo por confirmar", () => {
    const alto = [{ peligro: "Talud inestable", banda_residual: "A" }];
    expect(servidor.calcularSalida(BIEN, true, alto)).toEqual({
      salida: "no_sale",
      motivos: ["Riesgo residual ALTO: Talud inestable"],
    });
    expect(
      servidor.calcularSalida(con("herramientas_equipos", "en_perfecto_estado", false), false, BAJO)
        .salida
    ).toBe("no_sale");
  });
});

describe("las reglas de salida de cada empresa (#817)", () => {
  const items = servidor.CATALOGO_DE_SALIDA.flatMap((g) => g.items);
  const fijos = items.filter((i) => i.fijo);
  const ALTO = [{ peligro: "Talud inestable", banda_residual: "A" }];
  const MEDIO = [{ peligro: "Polvo", banda_residual: "M" }];
  const PESADOS = { riesgos_criticos: { equipos_moviles_pesados: true } };

  it("el celular tiene el mismo catálogo y responde lo mismo con cualquier regla", () => {
    expect(cliente.CATALOGO_DE_SALIDA).toEqual(servidor.CATALOGO_DE_SALIDA);
    for (const item of items) {
      for (const resultado of servidor.SALIDAS) {
        const reglas = { [item.clave]: resultado };
        const todoMal = Object.fromEntries(
          GRUPOS_SIEMPRE.map((g) => [
            g.id,
            Object.fromEntries(g.conceptos.map((c) => [c.id, g.id === "riesgos_criticos"])),
          ])
        );
        const args = [todoMal, true, MEDIO, reglas] as const;
        expect(cliente.calcularSalida(...args)).toEqual(servidor.calcularSalida(...args));
      }
    }
  });

  it("los tres fijos son los decididos y ninguna empresa los cambia", () => {
    expect(fijos.map((i) => [i.clave, i.deFabrica])).toEqual([
      ["residual.A", "no_sale"],
      ["herramientas_equipos.en_perfecto_estado", "no_sale"],
      ["riesgos_criticos.equipos_moviles_pesados", "sale"],
    ]);
    const aflojar = Object.fromEntries(fijos.map((i) => [i.clave, "sale" as const]));
    expect(servidor.calcularSalida(BIEN, false, ALTO, aflojar).salida).toBe("no_sale");
    const apretar = { "riesgos_criticos.equipos_moviles_pesados": "no_sale" as const };
    expect(servidor.calcularSalida(PESADOS, false, BAJO, apretar).salida).toBe("sale");
    expect(servidor.soloLoCambiado({ ...aflojar, ...apretar })).toEqual({});
  });

  it("lo que la empresa cambia manda, y lo demás queda como de fábrica", () => {
    const reglas = {
      "epp.casco": "no_sale" as const,
      "riesgos_criticos.trabajos_altura": "sale" as const,
      "residual.M": "espera" as const,
    };
    const sinCasco = { epp: { casco: false, arnes: false } };
    expect(servidor.calcularSalida(sinCasco, false, BAJO, reglas)).toEqual({
      salida: "no_sale",
      motivos: ["Sin EPP: Casco"],
    });
    const altura = { riesgos_criticos: { trabajos_altura: true, rayos: true } };
    expect(servidor.calcularSalida(altura, false, MEDIO, reglas)).toEqual({
      salida: "espera",
      motivos: ["Riesgo residual MEDIO: Polvo", "Rayos (tormentas eléctricas)"],
    });
    // Sin haber respondido el EPP no se le achaca nada.
    expect(servidor.calcularSalida({}, false, BAJO, reglas).salida).toBe("sale");
  });
});

describe("avisoDeSalida", () => {
  const FIRMADO = "2026-12-28T12:00:00Z";
  const base = { estado: "borrador" as const, firmada_en: FIRMADO, salida: "sale" as const };
  const aviso = (extra: object, puedeFirmar = true) =>
    avisoDeSalida({ ...base, ...extra }, puedeFirmar, () => "7:10");

  it("empieza al firmar, sin esperar la aprobación", () => {
    expect(aviso({ firmada_en: null })?.titulo).toBe("Falta tu firma para empezar");
    expect(aviso({})).toMatchObject({ tono: "g", titulo: "Puedes empezar la tarea" });
    // Sin el módulo de firmas no se le pide lo que no puede hacer.
    expect(aviso({ firmada_en: null }, false)?.titulo).toBe("Puedes empezar la tarea");
  });

  it("lo delicado espera al líder, y al confirmarlo puede empezar", () => {
    const espera = { salida: "espera", salida_motivos: ["Trabajos en altura"] };
    expect(aviso(espera)).toMatchObject({
      tono: "a",
      titulo: "Espera la confirmación de tu líder",
      motivos: ["Trabajos en altura"],
    });
    expect(
      aviso({ ...espera, estado: "aprobado", aprobado_por_nombre: "Líder", aprobado_en: FIRMADO })
    ).toMatchObject({ tono: "g", detalle: "Lo confirmó Líder · 7:10" });
  });

  it("si algo impide la tarea lo dice aunque falte la firma, y deja corregir", () => {
    expect(aviso({ salida: "no_sale", firmada_en: null, salida_motivos: ["X"] })).toMatchObject({
      tono: "r",
      titulo: "No empieces la tarea",
      corregir: true,
    });
  });

  it("el rechazo dice quién, cuándo y por qué; si ya podía salir, manda parar", () => {
    const rechazo = {
      estado: "rechazado",
      motivo_rechazo: "Falta un cono",
      aprobado_por_nombre: "Líder",
      aprobado_en: FIRMADO,
    };
    expect(aviso(rechazo)).toEqual({
      tono: "r",
      titulo: "Detén la tarea",
      detalle: "Lo rechazó Líder · 7:10",
      motivos: ["Falta un cono"],
      corregir: true,
    });
    expect(aviso({ ...rechazo, salida: "espera" })?.titulo).toBe("No empieces la tarea");
    // Los rechazados antes de este cambio no traen motivo ni salida: no fallan.
    expect(aviso({ estado: "rechazado", salida: null })).toBeNull();
  });

  it("solo habla el último IPERC de cada tarea, y solo en su turno", () => {
    const ahora = Date.parse("2026-12-28T20:00:00Z");
    const hace = (h: number) => new Date(ahora - h * 3_600_000).toISOString();
    const lista = [
      { id: 9, linea_base_id: 1, creado_en: hace(1) },
      { id: 8, linea_base_id: 1, creado_en: hace(2) },
      { id: 7, linea_base_id: 2, creado_en: hace(3) },
      { id: 3, linea_base_id: 3, creado_en: hace(HORAS_VIGENTE + 1) },
    ];
    expect([...idsVigentes(lista, ahora)].sort()).toEqual([7, 9]);
  });

  it("la etiqueta de la lista no contradice al cartel", () => {
    expect(estadoDelIperc({ ...base }).texto).toBe("Firmado");
    expect(estadoDelIperc({ ...base, salida: "espera" }).texto).toBe("Esperando aprobación");
    expect(estadoDelIperc({ ...base, salida: "no_sale", firmada_en: null }).texto).toBe("No sale");
  });
});
