/** tests/iperc-formato-cabecera.test.ts
 *
 * La cabecera y las verificaciones del formato FOR-SIG-SIC-013 v2.0 (#771, PR 2b):
 *  · El catálogo (15 EPP, 4 de orden y limpieza, 3 de herramientas y equipos, 9 de PETAR) y su copia del cliente.
 *  · El IPERC del celular no se acepta con un solo hueco: lugar, clasificación, PETAR sí/no y cada verificación.
 *  · Solo conceptos del catálogo, cada uno con Sí o No; el grupo PETAR solo cuenta si lleva PETAR.
 *  · El IPERC de la oficina no los necesita.
 */
import request from "supertest";
import { describe, it, expect, afterAll, beforeAll } from "vitest";

import * as cliente from "../client/src/components/iperc/formatoSic013";
import {
  CLASIFICACIONES,
  GRUPO_PETAR,
  GRUPOS_SIEMPRE,
  faltanPorVerificar,
  gruposAResponder,
  verificacionValida,
  otrosValidos,
  totalPorVerificar,
  MAX_TEXTO_OTROS,
} from "../src/modules/iperc/formatoSic013";
import { MODULOS } from "../src/modules/registry";
import { closeDatabase, withTenant } from "../src/server/config/database";
import { env } from "../src/server/config/env";
import { app, crearTenantDePrueba, borrarTenantDePrueba, dniUnico } from "./helpers";
import { cabeceraDelCelular, verificacionCompleta } from "./iperc-cabecera-fixture";

const BEARER = `Bearer ${env.platformAdminToken}`;
const PASSWORD = "ClaveDePrueba123";
const I = "/api/erp/iperc";

describe("Formato SIC-013: el catálogo", () => {
  it("trae los conceptos del papel: 16 riesgos críticos, 15 de EPP, 6 y 4 con su «Otros:», 9 de PETAR", () => {
    const por = Object.fromEntries(GRUPOS_SIEMPRE.map((g) => [g.id, g.conceptos.length]));
    expect(por).toEqual({
      riesgos_criticos: 16,
      epp: 15,
      orden_limpieza: 6,
      herramientas_equipos: 4,
    });
    expect(GRUPO_PETAR.conceptos).toHaveLength(9);
    expect(CLASIFICACIONES).toEqual(["rutinaria", "no_rutinaria", "critica"]);
  });

  it("los ids son únicos dentro de cada grupo (se guardan como clave)", () => {
    for (const g of [...GRUPOS_SIEMPRE, GRUPO_PETAR]) {
      const ids = g.conceptos.map((c) => c.id);
      expect(new Set(ids).size, g.id).toBe(ids.length);
    }
  });

  it("el cliente trae el mismo catálogo que el servidor", () => {
    expect(cliente.CLASIFICACIONES).toEqual(CLASIFICACIONES);
    expect(cliente.NOMBRE_DE_CLASIFICACION).toBeTruthy();
    expect(cliente.GRUPOS_SIEMPRE).toEqual(GRUPOS_SIEMPRE);
    expect(cliente.GRUPO_PETAR).toEqual(GRUPO_PETAR);
  });

  it("cuenta lo que falta según lleve o no PETAR", () => {
    // 16 riesgos críticos + 15 EPP + 5 de orden y limpieza + 3 de herramientas; PETAR suma 8 (el «Otros:» no cuenta)
    expect(faltanPorVerificar(undefined, false)).toBe(39);
    expect(faltanPorVerificar(undefined, true)).toBe(47);
    expect(totalPorVerificar(false)).toBe(39);
    expect(totalPorVerificar(true)).toBe(47);
    expect(faltanPorVerificar(verificacionCompleta(false), false)).toBe(0);
    expect(faltanPorVerificar(verificacionCompleta(false), true)).toBe(8);
    expect(faltanPorVerificar(verificacionCompleta(true, false), true)).toBe(0);
    expect(gruposAResponder(false).map((g) => g.id)).not.toContain("petar");
  });

  it("trae los 16 riesgos críticos, «Pisos sin charcos de agua» y las tres líneas «Otros:» del papel", () => {
    const grupo = (id: string) => [...GRUPOS_SIEMPRE, GRUPO_PETAR].find((g) => g.id === id)!;
    expect(grupo("riesgos_criticos").conceptos).toHaveLength(16);
    expect(grupo("riesgos_criticos").conceptos[0].texto).toBe(
      "Operación de equipos móviles pesados"
    );
    expect(grupo("riesgos_criticos").conceptos[15].texto).toBe(
      "Falla o colapso de infraestructura"
    );
    expect(grupo("orden_limpieza").conceptos.map((c) => c.id)).toContain("pisos_sin_charcos");
    const abiertos = [...GRUPOS_SIEMPRE, GRUPO_PETAR]
      .filter((g) => g.conceptos.some((c) => c.abierto))
      .map((g) => g.id);
    expect(abiertos).toEqual(["orden_limpieza", "herramientas_equipos", "petar"]);
  });

  it("«Otros:» es opcional: sin texto no cuenta; con texto pide su Sí/No", () => {
    const base = verificacionCompleta(false);
    expect(faltanPorVerificar(base, false, { orden_limpieza: "   " })).toBe(0);
    expect(faltanPorVerificar(base, false, { orden_limpieza: "Luz del pasadizo" })).toBe(1);
    expect(totalPorVerificar(false, { orden_limpieza: "Luz del pasadizo" })).toBe(40);
    const respondido = { ...base, orden_limpieza: { ...base.orden_limpieza, otros: true } };
    expect(faltanPorVerificar(respondido, false, { orden_limpieza: "Luz del pasadizo" })).toBe(0);
    // el cliente y el servidor cuentan igual
    expect(cliente.faltanPorVerificar(base, false, { orden_limpieza: "x" })).toBe(1);
  });

  it("valida los textos de «Otros:»: solo grupos que los tienen, cortos, y una respuesta exige texto", () => {
    expect(otrosValidos(undefined, verificacionCompleta(false))).toBe(true);
    expect(otrosValidos({ petar: "Trabajo en techo" }, undefined)).toBe(true);
    expect(otrosValidos({ epp: "no existe" }, undefined)).toBe(false);
    expect(otrosValidos({ inventado: "x" }, undefined)).toBe(false);
    expect(otrosValidos({ orden_limpieza: "x".repeat(MAX_TEXTO_OTROS + 1) }, undefined)).toBe(
      false
    );
    expect(otrosValidos({ orden_limpieza: "x".repeat(MAX_TEXTO_OTROS) }, undefined)).toBe(true);
    // un Sí/No a «Otros» sin haber escrito cuál
    expect(otrosValidos(undefined, { orden_limpieza: { otros: true } })).toBe(false);
    expect(otrosValidos({ orden_limpieza: "  " }, { orden_limpieza: { otros: false } })).toBe(
      false
    );
    expect(otrosValidos({ orden_limpieza: "Luz" }, { orden_limpieza: { otros: false } })).toBe(
      true
    );
  });

  it("solo acepta grupos y conceptos del formato, con true o false", () => {
    expect(verificacionValida(verificacionCompleta(true))).toBe(true);
    expect(verificacionValida({ inventado: { x: true } })).toBe(false);
    expect(verificacionValida({ epp: { casco: true, sombrero: true } })).toBe(false);
    expect(verificacionValida({ epp: { casco: "si" as unknown as boolean } })).toBe(false);
  });
});

describe("Formato SIC-013: el servidor", () => {
  let tenantId: string;
  let admin: ReturnType<typeof request.agent>;
  let conductor: ReturnType<typeof request.agent>;
  let baseId: number;
  let itemIds: number[];

  const llenar = (extra: object = {}, sin: string[] = []) => {
    const cuerpo: Record<string, unknown> = {
      origen: "celular",
      area_frente: "Cantera",
      ...cabeceraDelCelular(),
      linea_base_id: baseId,
      items: itemIds.map((id) => ({ linea_base_item_id: id, comprendido: true })),
      ...extra,
    };
    for (const k of sin) delete cuerpo[k];
    return conductor.post(I).send(cuerpo);
  };

  beforeAll(async () => {
    const e = await crearTenantDePrueba(PASSWORD);
    tenantId = e.tenant.id;
    const r = await request(app)
      .put(`/api/platform/tenants/${tenantId}/modulos`)
      .set("Authorization", BEARER)
      .send({
        configuraciones: MODULOS.map((m) => ({
          modulo: m.id,
          estado: ["iperc", "firmas", "mantenimiento"].includes(m.id)
            ? "habilitado"
            : "deshabilitado",
        })),
      });
    expect(r.status).toBe(200);
    admin = request.agent(app);
    const login = await admin
      .post("/api/auth/login")
      .send({ tenantSlug: e.tenant.slug, email: e.usuario.email, password: PASSWORD });
    expect(login.status).toBe(200);

    const dni = dniUnico();
    const alta = await admin
      .post("/api/erp/usuarios")
      .send({ nombre: "Conductor", dni, password: PASSWORD, rol: "conductor_mina" });
    expect(alta.status, JSON.stringify(alta.body)).toBe(201);
    conductor = request.agent(app);
    const l2 = await conductor
      .post("/api/auth/login")
      .send({ tenantSlug: e.tenant.slug, identificador: dni, password: PASSWORD });
    expect(l2.status, JSON.stringify(l2.body)).toBe(200);

    const base = await admin.post(`${I}/lineas-base`).send({
      proceso_actividad: "Carguío",
      area_frente: "Cantera",
      items: [
        {
          etapa_actividad: "Carguío",
          peligro: "Caída de rocas",
          riesgo: "Golpe",
          prob_inicial: "B",
          sev_inicial: 3,
          prob_residual: "D",
          sev_residual: 4,
          medidas_control: "Casco",
        },
      ],
    });
    expect(base.status, JSON.stringify(base.body)).toBe(201);
    baseId = base.body.id;
    const ap = await admin.patch(`${I}/lineas-base/${baseId}/estado`).send({ estado: "aprobado" });
    expect(ap.status).toBe(200);
    itemIds = (await admin.get(`${I}/lineas-base/${baseId}`)).body.items.map(
      (i: { id: number }) => i.id
    );
  }, 240_000);

  afterAll(async () => {
    await borrarTenantDePrueba(tenantId);
    await closeDatabase();
  }, 60_000);

  it("guarda la cabecera y las verificaciones, y el detalle las devuelve", async () => {
    const r = await llenar({
      lugar: "  Frente 3, banco 2 ",
      clasificacion: "no_rutinaria",
      pets: "PETS-OP-12",
      orden_trabajo: "OT-2026-044",
      equipos_usados: "Volquete V-01",
      herramientas_usadas: "Llaves",
      materiales_usados: "Aceite",
      verificacion: {
        ...verificacionCompleta(false),
        epp: { ...verificacionCompleta().epp, arnes: false },
      },
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const g = await conductor.get(`${I}/${r.body.id}`);
    expect(g.body).toMatchObject({
      lugar: "Frente 3, banco 2",
      clasificacion: "no_rutinaria",
      pets: "PETS-OP-12",
      requiere_petar: false,
      orden_trabajo: "OT-2026-044",
      equipos_usados: "Volquete V-01",
      herramientas_usadas: "Llaves",
      materiales_usados: "Aceite",
    });
    // un No también es una respuesta, y queda guardado
    expect(g.body.verificacion.epp.arnes).toBe(false);
    expect(g.body.verificacion.epp.casco).toBe(true);
    expect(Object.keys(g.body.verificacion).sort()).toEqual([
      "epp",
      "herramientas_equipos",
      "orden_limpieza",
      "riesgos_criticos",
    ]);
    expect(g.body.verificacion.riesgos_criticos.rayos).toBe(true);
    expect(g.body.verificacion_otros).toBeNull();
  });

  it("guarda lo escrito en «Otros:» con su Sí/No, y descarta una línea en blanco", async () => {
    const base = verificacionCompleta(false);
    const r = await llenar({
      verificacion: {
        ...base,
        orden_limpieza: { ...base.orden_limpieza, otros: false },
        herramientas_equipos: { ...base.herramientas_equipos },
      },
      verificacion_otros: {
        orden_limpieza: "  Luz del pasadizo ",
        herramientas_equipos: "   ",
      },
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const g = await conductor.get(`${I}/${r.body.id}`);
    expect(g.body.verificacion_otros).toEqual({ orden_limpieza: "Luz del pasadizo" });
    expect(g.body.verificacion.orden_limpieza.otros).toBe(false);
  });

  it("«Otros:» incoherente se rechaza: texto sin respuesta, respuesta sin texto o un grupo que no lo tiene", async () => {
    const base = verificacionCompleta(false);
    // escribió cuál pero no respondió Sí/No: el IPERC del celular no admite huecos
    const sinRespuesta = await llenar({ verificacion_otros: { orden_limpieza: "Luz" } });
    expect(sinRespuesta.status, JSON.stringify(sinRespuesta.body)).toBe(400);
    // respondió Sí/No a «Otros» sin escribir cuál
    const sinTexto = await llenar({
      verificacion: { ...base, orden_limpieza: { ...base.orden_limpieza, otros: true } },
    });
    expect(sinTexto.status, JSON.stringify(sinTexto.body)).toBe(400);
    // el EPP no tiene línea «Otros:»
    const sinLinea = await llenar({ verificacion_otros: { epp: "Rodilleras" } });
    expect(sinLinea.status, JSON.stringify(sinLinea.body)).toBe(400);
    // demasiado largo
    const largo = await llenar({
      verificacion: { ...base, orden_limpieza: { ...base.orden_limpieza, otros: true } },
      verificacion_otros: { orden_limpieza: "x".repeat(MAX_TEXTO_OTROS + 1) },
    });
    expect(largo.status, JSON.stringify(largo.body)).toBe(400);
  });

  it("no acepta un hueco: lugar, clasificación, PETAR sí/no o una verificación sin responder", async () => {
    for (const campo of ["lugar", "clasificacion", "requiere_petar", "verificacion"]) {
      const r = await llenar({}, [campo]);
      expect(r.status, campo).toBe(400);
    }
    const sinCasco = verificacionCompleta();
    delete sinCasco.epp.casco;
    expect((await llenar({ verificacion: sinCasco })).status).toBe(400);
    expect((await llenar({ lugar: "   " })).status).toBe(400);
  });

  it("rechaza conceptos que no son del formato y valores que no son Sí/No", async () => {
    const inventado = { ...verificacionCompleta(), casco_dorado: { x: true } };
    expect((await llenar({ verificacion: inventado })).status).toBe(400);
    const sombrero = verificacionCompleta();
    sombrero.epp.sombrero = true;
    expect((await llenar({ verificacion: sombrero })).status).toBe(400);
    const texto = verificacionCompleta() as Record<string, Record<string, unknown>>;
    texto.epp.casco = "si";
    expect((await llenar({ verificacion: texto })).status).toBe(400);
    expect((await llenar({ clasificacion: "urgente" })).status).toBe(400);
  });

  it("si requiere PETAR, hay que responder cuáles; si no lo requiere, ese grupo no se guarda", async () => {
    const sinPetar = await llenar({ requiere_petar: true });
    expect(sinPetar.status, JSON.stringify(sinPetar.body)).toBe(400);

    const completo = await llenar({
      requiere_petar: true,
      verificacion: {
        ...verificacionCompleta(true),
        petar: { ...verificacionCompleta(true).petar, altura: true, izaje: false },
      },
    });
    expect(completo.status, JSON.stringify(completo.body)).toBe(201);
    const g = await conductor.get(`${I}/${completo.body.id}`);
    expect(g.body.requiere_petar).toBe(true);
    expect(g.body.verificacion.petar).toMatchObject({ altura: true, izaje: false });

    // no lleva PETAR pero el cliente mandó el grupo: no se guarda
    const sobrante = await llenar({
      requiere_petar: false,
      verificacion: { ...verificacionCompleta(false), petar: { altura: true } },
    });
    expect(sobrante.status, JSON.stringify(sobrante.body)).toBe(201);
    const g2 = await conductor.get(`${I}/${sobrante.body.id}`);
    expect(Object.keys(g2.body.verificacion)).not.toContain("petar");
  });

  it("el IPERC de la oficina no necesita la cabecera ni las verificaciones", async () => {
    const r = await admin.post(I).send({
      area_frente: "Taller",
      linea_base_id: baseId,
      items: itemIds.map((id) => ({ linea_base_item_id: id })),
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const g = await admin.get(`${I}/${r.body.id}`);
    expect(g.body.lugar).toBeNull();
    expect(g.body.verificacion).toBeNull();
  });

  it("el PDF de un IPERC con cabecera y verificaciones se genera", async () => {
    const r = await llenar({ requiere_petar: true, verificacion: verificacionCompleta(true) });
    expect(r.status).toBe(201);
    const pdf = await conductor.get(`${I}/${r.body.id}/pdf`).buffer(true);
    expect(pdf.status).toBe(200);
    expect(pdf.headers["content-type"]).toMatch(/pdf/);
    // Se imprime con el formato de la mina: dos hojas A4 horizontales (cara 1 y cara 2).
    const texto = pdf.body.toString("latin1");
    expect((texto.match(/\/Type \/Page\b(?!s)/g) ?? []).length).toBe(2);
    expect(texto).toContain("/MediaBox [0 0 841.89 595.28]");
  });

  it("cada IPERC guarda con qué hoja del formato se llenó, y se reimprime con esa", async () => {
    const r = await llenar();
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.formato_version).toBe("FOR-SIG-SIC-013 v2.0");
    const g = await conductor.get(`${I}/${r.body.id}`);
    expect(g.body.formato_version).toBe("FOR-SIG-SIC-013 v2.0");
    // el nombre de la tarea del formato es el de la línea base de la que sale
    expect(g.body.linea_base_proceso).toBe("Carguío");
    // el cliente no manda la versión: no se puede falsear
    const falsa = await llenar({ formato_version: "FOR-SIG-SIC-013 v9.9" });
    expect(falsa.status).toBe(201);
    expect(falsa.body.formato_version).toBe("FOR-SIG-SIC-013 v2.0");
  });

  it("un IPERC anterior al formato (sin versión) sigue saliendo con el resumen de siempre", async () => {
    const r = await llenar();
    expect(r.status).toBe(201);
    await withTenant(tenantId, (c) =>
      c.query("UPDATE ipercs SET formato_version = NULL WHERE id = $1 AND tenant_id = $2", [
        r.body.id,
        tenantId,
      ])
    );
    const pdf = await conductor.get(`${I}/${r.body.id}/pdf`).buffer(true);
    expect(pdf.status).toBe(200);
    const texto = pdf.body.toString("latin1");
    // el resumen es vertical (A4 595 × 842), no el apaisado del formato
    expect(texto).toContain("/MediaBox [0 0 595.28 841.89]");
    expect(texto).not.toContain("/MediaBox [0 0 841.89 595.28]");
  });

  it("el PDF también sale con una línea «Otros:» escrita", async () => {
    const base = verificacionCompleta(true);
    const r = await llenar({
      requiere_petar: true,
      verificacion: { ...base, petar: { ...base.petar, otros: true } },
      verificacion_otros: { petar: "Trabajo en techo" },
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const pdf = await conductor.get(`${I}/${r.body.id}/pdf`).buffer(true);
    expect(pdf.status).toBe(200);
  });
});
