/** tests/visto-bueno-ssoma-cliente.test.ts
 *
 * El visto bueno de SSOMA (#739), la parte sin pantalla: cómo se dice, qué se le pide al servidor y el aviso del Centro.
 */
import { describe, it, expect } from "vitest";

import { avisosDelCentro } from "../client/src/components/mantenimiento/centroDeMantenimiento";
import {
  consultaDeRegistros,
  estadoDeVistoBueno,
  SIN_FILTROS,
} from "../client/src/components/mantenimiento/checklistsMantenimiento";
import type { ResumenMantenimiento } from "../client/src/components/mantenimiento/mantenimientoApi";

describe("visto bueno de SSOMA", () => {
  it("un checklist de conductor no pide visto bueno", () => {
    expect(estadoDeVistoBueno({ de_lider: false, visto_bueno: null })).toBeNull();
  });

  it("dice quién lo dio, o que está pendiente de SSOMA", () => {
    expect(
      estadoDeVistoBueno({
        de_lider: true,
        visto_bueno: { firmado_en: "2026-12-22T15:00:00Z", por_nombre: "Ing. Rojas" },
      })
    ).toEqual({ dado: true, texto: "Visto bueno de SSOMA: Ing. Rojas" });
    expect(estadoDeVistoBueno({ de_lider: true, visto_bueno: null })).toEqual({
      dado: false,
      texto: "Pendiente de SSOMA",
    });
  });

  it("pide los pendientes solo cuando se filtra por ellos", () => {
    expect(consultaDeRegistros(SIN_FILTROS, null)).toBe("?pageSize=25");
    expect(
      Object.fromEntries(
        new URLSearchParams(consultaDeRegistros({ ...SIN_FILTROS, sinVistoBueno: true }, null))
      )
    ).toEqual({ pageSize: "25", visto_bueno: "pendiente" });
  });

  it("el Centro avisa de los checklists de líderes sin visto bueno y manda a la lista filtrada", () => {
    const vacio = { total: 0, casos: [] };
    const resumen = {
      sin_area: 0,
      por_importar: 0,
      ordenes: null,
      checklists: {
        hechos_hoy: 0,
        sin_checklist_hoy: vacio,
        no_aptos_hoy: vacio,
        por_autorizar: vacio,
        sin_visto_bueno: {
          total: 3,
          casos: [
            { id: 12, unidad: "TFS-883", fallas: null },
            { id: 11, unidad: null, fallas: null },
          ],
        },
      },
    } as unknown as ResumenMantenimiento;
    const aviso = avisosDelCentro(resumen).find((a) => a.id === "sin-visto-bueno");
    expect(aviso).toMatchObject({
      tono: "amber",
      titulo: "3 checklists de líderes sin visto bueno de SSOMA",
      detalle: "TFS-883, #11 y 1 más",
      destino: { seccion: "checklists", filtros: { sinVistoBueno: true } },
    });
  });

  it("sin pendientes no hay aviso", () => {
    const vacio = { total: 0, casos: [] };
    const resumen = {
      sin_area: 0,
      por_importar: 0,
      ordenes: null,
      checklists: {
        hechos_hoy: 0,
        sin_checklist_hoy: vacio,
        no_aptos_hoy: vacio,
        por_autorizar: vacio,
        sin_visto_bueno: vacio,
      },
    } as unknown as ResumenMantenimiento;
    expect(avisosDelCentro(resumen).map((a) => a.id)).toEqual([]);
  });
});
