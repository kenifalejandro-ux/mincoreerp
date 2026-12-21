import { describe, expect, it } from "vitest";

import {
  faltaParaCompletar,
  pendienteDe,
  type PasosParaAviso,
} from "../client/src/components/ordenes_trabajo/pendienteDeFirma";

const pasos: PasosParaAviso = {
  recepcion: "lider",
  conductor: { id: "c1", nombre: "Conductor Uno" },
  conductor_firmo_en: null,
  lider_firmo_en: null,
  pasada_al_jefe_en: null,
};
const conductor = { id: "c1", rol: "conductor_mina" };
const lider = { id: "l1", rol: "leader_mina" };
const lider2 = { id: "l2", rol: "leader_mina2" };

describe("aviso de firma en la tarjeta", () => {
  it("al conductor que llenó el checklist le falta su firma; a otro conductor, nada", () => {
    expect(pendienteDe(pasos, conductor)).toBe("Falta tu firma de confirmación");
    expect(pendienteDe(pasos, { id: "c2", rol: "conductor_mina" })).toBeNull();
    expect(pendienteDe({ ...pasos, conductor_firmo_en: "ayer" }, conductor)).toBeNull();
  });

  it("al líder le falta firmar la recepción y luego pasarla; con modo jefe, nada", () => {
    expect(pendienteDe(pasos, lider)).toBe("Falta tu firma de recepción");
    expect(pendienteDe({ ...pasos, lider_firmo_en: "hoy" }, lider)).toBe("Falta pasarla al jefe");
    expect(pendienteDe({ ...pasos, pasada_al_jefe_en: "hoy" }, lider)).toBeNull();
    expect(pendienteDe({ ...pasos, recepcion: "jefe" }, lider)).toBeNull();
  });

  it("el segundo líder recibe el mismo aviso que el primero", () => {
    expect(pendienteDe(pasos, lider2)).toBe("Falta tu firma de recepción");
    expect(pendienteDe({ ...pasos, lider_firmo_en: "hoy" }, lider2)).toBe("Falta pasarla al jefe");
  });

  it("si el líder es quien llenó el checklist, le faltan las dos cosas", () => {
    expect(pendienteDe({ ...pasos, conductor: { id: "l1", nombre: "Líder Uno" } }, lider)).toBe(
      "Falta tu firma de confirmación y tu firma de recepción"
    );
  });

  it("sin sesión o con otro perfil no hay aviso", () => {
    expect(pendienteDe(pasos, null)).toBeNull();
    expect(pendienteDe(pasos, { id: "j1", rol: "jefe_mantenimiento" })).toBeNull();
  });

  it("al mecánico le dice qué falta para completar, y deja de decirlo cuando ya firmó", () => {
    expect(faltaParaCompletar(pasos)).toBe(
      "Para completarla falta la firma de Conductor Uno, que llenó el checklist"
    );
    expect(faltaParaCompletar({ ...pasos, conductor_firmo_en: "hoy" })).toBeNull();
  });
});
