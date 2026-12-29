/** tests/resumen-de-jornada-cliente.test.ts
 *
 * El resumen de la jornada en el celular (#774), sin React: cómo queda cada punto del día, cuándo se puede abrir el
 * resumen y qué sigue en la cola del teléfono.
 */
import { describe, expect, it } from "vitest";

import {
  jornadaCerrada,
  lineasDelResumen,
  NADA_POR_ENVIAR,
  porEnviarDeHoy,
  type DatosDelResumen,
  type JornadaDelDia,
} from "../client/src/components/jornada/resumenDeJornada";

const AHORA = new Date("2026-12-28T15:00:00-05:00");
const HOY = "2026-12-28T08:00:00-05:00";
const TODO = { fatiga: true, checklists: true, iperc: true };

const jornada = (cambios: Partial<JornadaDelDia> = {}): JornadaDelDia => ({
  usuario_id: "u1",
  usuario_nombre: "Conductor Uno",
  fatiga: [{ resultado: "apto", creado_en: HOY }],
  checklists: [
    {
      id: 1,
      equipo_id: 1,
      placa_codigo: "T0J-829",
      activo_texto: null,
      resultado: "bien",
      salida: "libre",
      creado_en: HOY,
    },
  ],
  ipercs: [{ id: 1, estado: "borrador", salida: "sale", firmado: true, creado_en: HOY }],
  ...cambios,
});

const lineas = (j: JornadaDelDia | null, cambios: Partial<DatosDelResumen> = {}) =>
  lineasDelResumen({
    jornada: j,
    porEnviar: NADA_POR_ENVIAR,
    con: TODO,
    propio: true,
    ahora: AHORA,
    ...cambios,
  });
const texto = (l: ReturnType<typeof lineas>, clave: string) =>
  l.find((x) => x.clave === clave)?.texto;

describe("resumen de la jornada: cada punto del día", () => {
  it("con todo llenado la jornada se cierra", () => {
    const l = lineas(jornada());
    expect(l.map((x) => x.texto)).toEqual(["Apto", "Sin fallas", "Firmado", "Apta: puede salir"]);
    expect(jornadaCerrada(l)).toBe(true);
  });

  it("sin nada registrado no se cierra", () => {
    const l = lineas(null);
    expect(texto(l, "fatiga")).toBe("Pendiente");
    expect(texto(l, "iperc")).toBe("Pendiente");
    expect(jornadaCerrada(l)).toBe(false);
  });

  it("falta el IPERC o está rechazado: no se cierra", () => {
    expect(jornadaCerrada(lineas(jornada({ ipercs: [] })))).toBe(false);
    const rechazado = lineas(
      jornada({
        ipercs: [{ id: 1, estado: "rechazado", salida: "sale", firmado: true, creado_en: HOY }],
      })
    );
    expect(texto(rechazado, "iperc")).toBe("Rechazado");
    expect(jornadaCerrada(rechazado)).toBe(false);
  });

  it("vale el último IPERC: el corregido tapa al rechazado", () => {
    const l = lineas(
      jornada({
        ipercs: [
          { id: 1, estado: "rechazado", salida: "sale", firmado: true, creado_en: HOY },
          { id: 2, estado: "aprobado", salida: "sale", firmado: true, creado_en: HOY },
        ],
      })
    );
    expect(texto(l, "iperc")).toBe("Aprobado");
  });

  it("si la fatiga no sale apta, la jornada termina ahí", () => {
    const l = lineas(
      jornada({
        fatiga: [{ resultado: "no_conduce", creado_en: HOY }],
        checklists: [],
        ipercs: [],
      })
    );
    expect(texto(l, "checklist")).toBe("No aplica");
    expect(texto(l, "iperc")).toBe("No aplica");
    expect(jornadaCerrada(l)).toBe(true);
  });

  it("solo aparecen los módulos que la persona tiene", () => {
    const l = lineas(jornada({ fatiga: undefined, ipercs: undefined }), {
      con: { fatiga: false, checklists: true, iperc: false },
    });
    expect(l.map((x) => x.clave)).toEqual(["checklist", "salida"]);
    expect(jornadaCerrada(l)).toBe(true);
  });

  it("sin firma dice «tu firma» a su dueño y «su firma» a quien mira la de otro", () => {
    const sinFirma = jornada({
      ipercs: [{ id: 1, estado: "borrador", salida: "sale", firmado: false, creado_en: HOY }],
    });
    expect(texto(lineas(sinFirma), "iperc")).toBe("Falta tu firma");
    expect(texto(lineas(sinFirma, { propio: false }), "iperc")).toBe("Falta su firma");
  });

  it("lo guardado sin señal cuenta como llenado", () => {
    const l = lineas(null, { porEnviar: { fatiga: true, checklist: true, iperc: true } });
    expect(texto(l, "fatiga")).toBe("Guardado, falta enviar");
    expect(texto(l, "salida")).toBe("Se sabe al enviar");
    expect(jornadaCerrada(l)).toBe(true);
  });
});

describe("resumen de la jornada: la cola del teléfono", () => {
  const entrada = (url: string, cuando = HOY, metodo = "POST") => ({
    url,
    metodo,
    creadoEn: new Date(cuando).getTime(),
  });

  it("reconoce los registros de hoy y nada más", () => {
    expect(
      porEnviarDeHoy(
        [entrada("/api/erp/fatiga"), entrada("http://x.test/api/erp/iperc?a=1")],
        AHORA
      )
    ).toEqual({ fatiga: true, checklist: false, iperc: true });
  });

  it("ignora lo de ayer, lo que no es un alta y las fotos", () => {
    expect(
      porEnviarDeHoy(
        [
          entrada("/api/erp/checklists", "2026-12-27T08:00:00-05:00"),
          entrada("/api/erp/checklists", HOY, "PATCH"),
          entrada("/api/erp/checklists/por-cliente/abc/fotos"),
        ],
        AHORA
      )
    ).toEqual(NADA_POR_ENVIAR);
  });
});
