/** tests/mantenimiento-programacion-cliente.test.ts
 *
 * M10 PR3: la lógica del formulario «Programar MP» y los textos de «Por programar», sin pantalla
 * (client/src/components/mantenimiento/programacionFormulario.ts y calendarioPreventivo.ts).
 */
import { describe, expect, it } from "vitest";

import {
  desplazamientoParaVer,
  diaYMes,
  diasDelCalendario,
  textoDeProgramado,
  textoDeVencimiento,
  type PorProgramar,
} from "../client/src/components/mantenimiento/calendarioPreventivo";
import {
  formularioDeOrden,
  type ServicioInicial,
} from "../client/src/components/mantenimiento/serviciosFormulario";
import {
  cuerpoDeProgramacion,
  formularioDeProgramacion,
  MAX_DIAS_ADELANTE,
  problemaDeProgramacion,
  type FormularioDeProgramacion,
} from "../client/src/components/mantenimiento/programacionFormulario";

const HOY = "2026-12-01";
const equipo = (extra: Partial<PorProgramar> = {}): PorProgramar => ({
  equipo_id: 7,
  placa_codigo: "V-7",
  tipo: "Volquete",
  area: null,
  estado: "proximo",
  nivel: 2,
  paso: 1,
  medida: "horometro",
  lectura: 1230,
  en_lectura: 1250,
  faltan: 20,
  dias_estimados: 2,
  fecha_estimada: "2026-12-03",
  faltan_repuestos: [],
  ...extra,
});
const bueno = (extra: Partial<FormularioDeProgramacion> = {}): FormularioDeProgramacion => ({
  equipoId: "7",
  fecha: "2026-12-03",
  hora: "07:30",
  lugar: "Taller",
  duracion: "4",
  mecanico: "",
  ...extra,
});

describe("Programar MP: con qué abre", () => {
  it("sin nada tocado abre vacío, hoy, a las 7, en el taller y por 4 horas", () => {
    expect(formularioDeProgramacion({}, [equipo()], HOY)).toEqual({
      equipoId: "",
      fecha: HOY,
      hora: "07:00",
      lugar: "Taller",
      duracion: "4",
      mecanico: "",
    });
  });

  it("con un equipo tocado propone su día estimado, y nunca uno que ya pasó", () => {
    expect(formularioDeProgramacion({ equipoId: 7 }, [equipo()], HOY)).toMatchObject({
      equipoId: "7",
      fecha: "2026-12-03",
    });
    expect(
      formularioDeProgramacion({ equipoId: 7 }, [equipo({ fecha_estimada: "2026-11-20" })], HOY)
        .fecha
    ).toBe(HOY);
    expect(
      formularioDeProgramacion({ equipoId: 7 }, [equipo({ fecha_estimada: HOY })], HOY).fecha
    ).toBe(HOY);
  });

  it("el día que se tocó manda sobre el estimado", () => {
    expect(
      formularioDeProgramacion({ equipoId: 7, fecha: "2026-12-20" }, [equipo()], HOY).fecha
    ).toBe("2026-12-20");
    expect(formularioDeProgramacion({ fecha: "2026-12-20" }, [equipo()], HOY).equipoId).toBe("");
  });

  it("un equipo que ya no está entre las opciones no se elige solo", () => {
    expect(formularioDeProgramacion({ equipoId: 99 }, [equipo()], HOY).equipoId).toBe("");
  });
});

describe("Programar MP: qué le falta", () => {
  it("un formulario bueno no tiene problema", () => {
    expect(problemaDeProgramacion(bueno(), HOY)).toBeNull();
  });

  it.each([
    ["sin equipo", { equipoId: "" }, "Elige el equipo."],
    ["sin fecha", { fecha: "" }, "Indica la fecha del servicio."],
    ["fecha escrita a medias", { fecha: "2026-12" }, "Indica la fecha del servicio."],
    ["fecha que no existe", { fecha: "2026-02-31" }, "Indica la fecha del servicio."],
    ["fecha con texto", { fecha: "mañana" }, "Indica la fecha del servicio."],
    ["fecha que ya pasó", { fecha: "2026-11-30" }, "La fecha ya pasó."],
    ["hora vacía", { hora: "" }, "Escribe la hora, por ejemplo 07:30."],
    ["hora 24:00", { hora: "24:00" }, "Escribe la hora, por ejemplo 07:30."],
    ["hora sin cero", { hora: "7:30" }, "Escribe la hora, por ejemplo 07:30."],
    ["lugar vacío", { lugar: "" }, "Escribe el lugar."],
    ["lugar en blanco", { lugar: "   " }, "Escribe el lugar."],
    ["lugar larguísimo", { lugar: "x".repeat(101) }, "El lugar pasa de 100 caracteres."],
    ["duración vacía", { duracion: "" }, "La duración es de 1 a 72 horas, en números enteros."],
    ["duración 0", { duracion: "0" }, "La duración es de 1 a 72 horas, en números enteros."],
    ["duración 73", { duracion: "73" }, "La duración es de 1 a 72 horas, en números enteros."],
    [
      "duración decimal",
      { duracion: "4.5" },
      "La duración es de 1 a 72 horas, en números enteros.",
    ],
    [
      "duración con coma",
      { duracion: "4,5" },
      "La duración es de 1 a 72 horas, en números enteros.",
    ],
    [
      "duración con texto",
      { duracion: "cuatro" },
      "La duración es de 1 a 72 horas, en números enteros.",
    ],
    [
      "duración negativa",
      { duracion: "-2" },
      "La duración es de 1 a 72 horas, en números enteros.",
    ],
  ])("%s", (_nombre, cambio, texto) => {
    expect(problemaDeProgramacion(bueno(cambio), HOY)).toBe(texto);
  });

  it("los límites valen: hoy sí, 400 días sí, 401 no; 1 y 72 horas sí; 100 letras de lugar sí", () => {
    expect(problemaDeProgramacion(bueno({ fecha: HOY }), HOY)).toBeNull();
    expect(problemaDeProgramacion(bueno({ fecha: "2028-01-05" }), HOY)).toBeNull();
    expect(MAX_DIAS_ADELANTE).toBe(400);
    expect(problemaDeProgramacion(bueno({ fecha: "2028-01-06" }), HOY)).toBe(
      "La fecha está demasiado lejos."
    );
    expect(problemaDeProgramacion(bueno({ duracion: "1" }), HOY)).toBeNull();
    expect(problemaDeProgramacion(bueno({ duracion: "72" }), HOY)).toBeNull();
    expect(problemaDeProgramacion(bueno({ lugar: "x".repeat(100) }), HOY)).toBeNull();
    expect(problemaDeProgramacion(bueno({ fecha: "2028-02-29" }), "2028-02-01")).toBeNull();
  });

  it("dice primero lo primero que falta", () => {
    expect(problemaDeProgramacion(bueno({ equipoId: "", fecha: "", lugar: "" }), HOY)).toBe(
      "Elige el equipo."
    );
  });
});

describe("Programar MP: lo que se envía", () => {
  it("lleva el código fijo, los números como números y el lugar sin espacios de más", () => {
    expect(
      cuerpoDeProgramacion("c-1", bueno({ lugar: "  Cantera Sur  ", duracion: "08" }))
    ).toEqual({
      cliente_uuid: "c-1",
      equipo_id: 7,
      fecha: "2026-12-03",
      hora: "07:30",
      lugar: "Cantera Sur",
      duracion_horas: 8,
    });
  });

  it("sin mecánico no manda el campo; con él, lo manda", () => {
    expect("asignado_a" in cuerpoDeProgramacion("c", bueno())).toBe(false);
    expect(cuerpoDeProgramacion("c", bueno({ mecanico: "u-1" })).asignado_a).toBe("u-1");
  });

  it("no manda el nivel: lo decide el servidor (el que le toca al equipo)", () => {
    expect("nivel" in cuerpoDeProgramacion("c", bueno())).toBe(false);
  });
});

describe("Por programar: los textos", () => {
  it("vencido dice cuánto se pasó, con su unidad", () => {
    expect(textoDeVencimiento(equipo({ estado: "vencido", faltan: -90 }))).toBe(
      "vencido: pasó 90 h"
    );
    expect(
      textoDeVencimiento(equipo({ estado: "vencido", faltan: -1500, medida: "odometro" }))
    ).toBe("vencido: pasó 1,500 km");
    // Justo en la lectura del servicio (faltan 0) también está vencido: no debe salir «-0».
    expect(textoDeVencimiento(equipo({ estado: "vencido", faltan: 0 }))).not.toMatch(/-0/);
  });

  it("próximo dice el día y los días que faltan, en singular y plural", () => {
    expect(textoDeVencimiento(equipo({ dias_estimados: 2, fecha_estimada: "2026-12-03" }))).toBe(
      "vence aprox. el 03/12 · en 2 días"
    );
    expect(textoDeVencimiento(equipo({ dias_estimados: 1, fecha_estimada: "2026-12-02" }))).toBe(
      "vence aprox. el 02/12 · en 1 día"
    );
  });

  it("«dd/mm» respeta el año nuevo", () => {
    expect(diaYMes("2027-01-05")).toBe("05/01");
    expect(diaYMes("2026-12-31")).toBe("31/12");
  });
});

describe("El aviso de que se programó", () => {
  it("dice qué, cuándo y a qué hora; sin datos, algo corto", () => {
    expect(
      textoDeProgramado({ placa_codigo: "V-7", nivel: 2, fecha: "2026-12-03", hora: "07:30" })
    ).toBe("Servicio programado: V-7 · MP2 el 03/12 a las 07:30.");
    expect(textoDeProgramado(null)).toBe("Servicio programado.");
    expect(textoDeProgramado({ id: 1 })).toBe("Servicio programado.");
    expect(textoDeProgramado({ placa_codigo: "V-7", nivel: 2, fecha: null, hora: "07:30" })).toBe(
      "Servicio programado."
    );
  });

  it("«Ir a ese día» corre el calendario hasta que la fecha salga a la vista", () => {
    const hoy = "2026-12-01";
    for (const fecha of ["2026-12-01", "2027-01-03", "2027-01-04", "2027-01-20", "2027-12-31"]) {
      const dias = diasDelCalendario(hoy, desplazamientoParaVer(hoy, fecha));
      expect(dias, fecha).toContain(fecha);
    }
    // Hoy o un día que ya pasó no corren nada hacia atrás.
    expect(desplazamientoParaVer(hoy, "2026-12-01")).toBe(0);
    expect(desplazamientoParaVer(hoy, "2026-11-01")).toBe(0);
    // Lo que no se ve ahora, sí se ve después de correr.
    expect(diasDelCalendario(hoy, 0)).not.toContain("2027-01-20");
  });
});

describe("Registrar servicio desde una orden completada", () => {
  const AHORA = new Date("2026-12-01T20:00:00Z");
  const orden: ServicioInicial = { nivel: 2, paso: 1, hechoEn: "2026-12-01T15:00:00Z" };
  const eq = {
    equipo_id: 7,
    placa_codigo: "V-7",
    tipo: "Volquete",
    plan_id: 1,
    medida: "horometro" as const,
    medidor_del_equipo: "horometro" as const,
    lectura: 1240,
    propiedad: "propia" as const,
    estado: "vencido" as const,
    motivo: null,
    ultimo: { lectura: 1000 },
    proximo: { nivel: 2 as const, paso: 1, faltan: -10, en_lectura: 1250 },
  };

  it("abre con el nivel y la posición de la orden, la lectura actual y la hora de AHORA", () => {
    const { form, desdeOrden } = formularioDeOrden(
      eq,
      orden,
      [1, 2, 1, 3],
      "01/12/2026, 10:00",
      AHORA
    );
    expect(desdeOrden).toBe(true);
    expect(form).toMatchObject({
      nivel: 2,
      paso: 1,
      lectura: "1240",
      abierto: AHORA.toISOString(),
    });
    // No usa la hora de cierre: con ella se rechazaría si hay lecturas posteriores mayores.
    expect(form.abierto).not.toBe(orden.hechoEn);
    expect(form.observacion).toBe("Orden de trabajo cerrada el 01/12/2026, 10:00");
  });

  it("si el plan ya no usa el nivel de la orden, abre como siempre y no dice que viene de ella", () => {
    const { form, desdeOrden } = formularioDeOrden(eq, orden, [1], "x", AHORA);
    expect(desdeOrden).toBe(false);
    expect(form).toMatchObject({ nivel: 2, paso: null, observacion: "" });
  });

  it("si la posición ya no es de ese nivel, la deja a decisión del servidor", () => {
    const { form, desdeOrden } = formularioDeOrden(eq, orden, [2, 1, 2], "x", AHORA);
    expect(desdeOrden).toBe(true);
    expect(form.paso).toBeNull();
    expect(form.nivel).toBe(2);
  });

  it("una posición que sí coincide se conserva, también si el nivel se repite en el ciclo", () => {
    expect(
      formularioDeOrden(eq, { ...orden, nivel: 1, paso: 2 }, [1, 2, 1, 3], "x", AHORA).form
    ).toMatchObject({
      nivel: 1,
      paso: 2,
    });
  });
});
