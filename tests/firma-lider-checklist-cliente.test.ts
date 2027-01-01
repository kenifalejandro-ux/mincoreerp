/** tests/firma-lider-checklist-cliente.test.ts — cómo se dice en la laptop la firma del líder en un checklist. */
import { describe, expect, it } from "vitest";

import {
  consultaDeRegistros,
  estadoDeFirmaDelLider,
  SIN_FILTROS,
} from "../client/src/components/mantenimiento/checklistsMantenimiento";

const AHORA = new Date("2027-01-01T15:00:00Z");
const base = { pide_firma_lider: true, firma_lider: null, creado_en: "2026-12-31T15:00:00Z" };

describe("La firma del líder en un checklist", () => {
  it("el que no la lleva no dice nada", () => {
    expect(estadoDeFirmaDelLider({ ...base, pide_firma_lider: false }, AHORA)).toBeNull();
  });

  it("si falta se reclama solo la última semana, también al cruzar el año", () => {
    expect(estadoDeFirmaDelLider(base, AHORA)).toEqual({
      dado: false,
      reclama: true,
      texto: "Falta la firma del líder",
    });
    const vieja = { ...base, creado_en: "2026-12-24T14:00:00Z" };
    expect(estadoDeFirmaDelLider(vieja, AHORA)?.reclama).toBe(false);
  });

  it("firmado dice quién, aunque la empresa ya no use firmas", () => {
    const firma_lider = { firmado_en: "2026-12-31T16:00:00Z", por_nombre: "Luis Ríos" };
    expect(estadoDeFirmaDelLider({ ...base, pide_firma_lider: false, firma_lider }, AHORA)).toEqual(
      { dado: true, reclama: false, texto: "Firmado por el líder: Luis Ríos" }
    );
  });

  it("el filtro «Pendientes de mi firma» viaja solo si se pide", () => {
    expect(consultaDeRegistros(SIN_FILTROS, null)).not.toContain("firma_lider");
    expect(consultaDeRegistros({ ...SIN_FILTROS, sinFirmaDelLider: true }, null)).toContain(
      "firma_lider=pendiente"
    );
  });
});
