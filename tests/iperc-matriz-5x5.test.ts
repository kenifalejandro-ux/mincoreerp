/** tests/iperc-matriz-5x5.test.ts
 *
 * La matriz de riesgo del formato FOR-SIG-SIC-013 v2.0 de la mina (#771, PR 2a):
 *  · La tabla de consulta 5×5 (no es un producto), sus bandas y sus tres trampas.
 *  · El servidor calcula el ranking y la banda, inicial y residual; no se los acepta al cliente.
 *  · Las líneas base viejas (4×4) no se convierten: quedan «por re-evaluar» y no se ofrecen para llenar.
 *  · El cliente trae la misma tabla que el servidor.
 */
import request from "supertest";
import { describe, it, expect, afterAll, beforeAll } from "vitest";

import {
  BANDAS as BANDAS_CLIENTE,
  NOMBRE_DE_PROBABILIDAD as NOMBRE_PROB_CLIENTE,
  NOMBRE_DE_SEVERIDAD as NOMBRE_SEV_CLIENTE,
  PROBABILIDADES as PROB_CLIENTE,
  bandaDe as bandaCliente,
  rankingDe as rankingCliente,
} from "../client/src/components/iperc/matrizRiesgo";
import {
  BANDAS,
  NOMBRE_DE_PROBABILIDAD,
  NOMBRE_DE_SEVERIDAD,
  PROBABILIDADES,
  SEVERIDADES,
  bandaDe,
  calcularEvaluacion,
  rankingDe,
} from "../src/modules/iperc/matrizRiesgo";
import { MODULOS } from "../src/modules/registry";
import { closeDatabase, withTenant } from "../src/server/config/database";
import { env } from "../src/server/config/env";
import { app, crearTenantDePrueba, borrarTenantDePrueba, dniUnico } from "./helpers";
import { cabeceraDelCelular } from "./iperc-cabecera-fixture";

const BEARER = `Bearer ${env.platformAdminToken}`;
const PASSWORD = "ClaveDePrueba123";
const I = "/api/erp/iperc";

describe("Matriz 5×5 de la mina: la tabla", () => {
  // Las 25 celdas del Excel (Hoja1): filas = severidad 1..5, columnas = probabilidad A..E.
  const TABLA = [
    [1, 2, 4, 7, 11],
    [3, 5, 8, 12, 16],
    [6, 9, 13, 17, 20],
    [10, 14, 18, 21, 23],
    [15, 19, 22, 24, 25],
  ];

  it("cada cruce da el ranking de la tabla de la mina, no un producto", () => {
    for (const sev of SEVERIDADES) {
      for (const prob of PROBABILIDADES) {
        expect(rankingDe(prob, sev), `${prob}-${sev}`).toBe(
          TABLA[sev - 1][PROBABILIDADES.indexOf(prob)]
        );
      }
    }
    // A-5 (Común, Menor) = 15 y E-1 (Prácticamente imposible, Catastrófico) = 11: un producto daría otra cosa.
    expect(rankingDe("A", 5)).toBe(15);
    expect(rankingDe("E", 1)).toBe(11);
  });

  it("los 25 rankings son distintos y van de 1 a 25", () => {
    const todos = TABLA.flat().sort((a, b) => a - b);
    expect(todos).toEqual(Array.from({ length: 25 }, (_, i) => i + 1));
  });

  it("las bandas: 1-8 alto, 9-15 medio, 16-25 bajo (el número chico es lo grave)", () => {
    expect(bandaDe(1)).toBe("A");
    expect(bandaDe(8)).toBe("A");
    expect(bandaDe(9)).toBe("M");
    expect(bandaDe(15)).toBe("M");
    expect(bandaDe(16)).toBe("B");
    expect(bandaDe(25)).toBe("B");
    expect(BANDAS.A.plazo).toBe("0 a 24 horas");
    expect(BANDAS.M.plazo).toBe("0 a 72 horas");
    expect(BANDAS.B.plazo).toBe("1 mes");
  });

  it("la letra A es «Común» en la probabilidad y «Alto» en la banda: no se mezclan", () => {
    expect(NOMBRE_DE_PROBABILIDAD.A).toBe("Común");
    expect(BANDAS.A.nombre).toBe("Alto");
    expect(NOMBRE_DE_SEVERIDAD[1]).toBe("Catastrófico");
    expect(NOMBRE_DE_SEVERIDAD[5]).toBe("Menor");
  });

  it("calcula inicial y residual por separado", () => {
    expect(
      calcularEvaluacion({ prob_inicial: "C", sev_inicial: 2, prob_residual: "E", sev_residual: 4 })
    ).toEqual({
      prob_inicial: "C",
      sev_inicial: 2,
      ranking_inicial: 8,
      banda_inicial: "A",
      prob_residual: "E",
      sev_residual: 4,
      ranking_residual: 23,
      banda_residual: "B",
    });
  });

  it("el cliente trae la misma tabla, los mismos nombres y las mismas bandas", () => {
    expect([...PROB_CLIENTE]).toEqual([...PROBABILIDADES]);
    for (const sev of SEVERIDADES) {
      for (const prob of PROBABILIDADES) {
        expect(rankingCliente(prob, sev), `${prob}-${sev}`).toBe(rankingDe(prob, sev));
      }
    }
    for (let r = 1; r <= 25; r++) expect(bandaCliente(r)).toBe(bandaDe(r));
    expect(BANDAS_CLIENTE).toEqual(BANDAS);
    expect(NOMBRE_PROB_CLIENTE).toEqual(NOMBRE_DE_PROBABILIDAD);
    expect(NOMBRE_SEV_CLIENTE).toEqual(NOMBRE_DE_SEVERIDAD);
  });
});

describe("Matriz 5×5 en el servidor", () => {
  let tenantId: string;
  let admin: ReturnType<typeof request.agent>;
  let conductor: ReturnType<typeof request.agent>;
  let baseViejaId: number;
  let itemViejoIds: number[];

  const eval5x5 = { prob_inicial: "B", sev_inicial: 2, prob_residual: "D", sev_residual: 3 };
  const item = (extra: object = {}) => ({
    etapa_actividad: "Carguío",
    peligro: "Caída de rocas",
    riesgo: "Golpe",
    medidas_control: "Casco y distancia",
    ...eval5x5,
    ...extra,
  });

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

    // Una línea base APROBADA que trae la evaluación vieja (4×4), como las de antes de esta migración.
    await withTenant(tenantId, async (c) => {
      const u = await c.query(`SELECT id FROM usuarios WHERE tenant_id = $1 LIMIT 1`, [tenantId]);
      const lb = await c.query(
        `INSERT INTO iperc_lineas_base (tenant_id, proceso_actividad, estado, creado_por, aprobado_por, aprobado_en)
         VALUES ($1, 'Línea base vieja', 'aprobado', $2, $2, now()) RETURNING id`,
        [tenantId, u.rows[0].id]
      );
      baseViejaId = lb.rows[0].id;
      itemViejoIds = [];
      for (const peligro of ["Peligro viejo 1", "Peligro viejo 2"]) {
        const it = await c.query(
          `INSERT INTO iperc_linea_base_items
             (tenant_id, linea_base_id, etapa_actividad, peligro, riesgo, probabilidad, severidad, medidas_control)
           VALUES ($1, $2, 'Etapa', $3, 'Riesgo', 2, 3, 'Control') RETURNING id`,
          [tenantId, baseViejaId, peligro]
        );
        itemViejoIds.push(it.rows[0].id);
      }
    });
  }, 240_000);

  afterAll(async () => {
    await borrarTenantDePrueba(tenantId);
    await closeDatabase();
  }, 60_000);

  it("una línea base nueva guarda la evaluación con el ranking y la banda que calcula el servidor", async () => {
    // Si el cliente manda ranking y banda a mano, se ignoran.
    const r = await admin.post(`${I}/lineas-base`).send({
      proceso_actividad: "Nueva 5×5",
      items: [item({ ranking_inicial: 25, banda_inicial: "B" })],
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    // B-2 → 5 (ALTO); residual D-3 → 17 (BAJO)
    expect(r.body.items[0]).toMatchObject({
      prob_inicial: "B",
      sev_inicial: 2,
      ranking_inicial: 5,
      banda_inicial: "A",
      prob_residual: "D",
      sev_residual: 3,
      ranking_residual: 17,
      banda_residual: "B",
    });
  });

  it("rechaza una probabilidad que no es A-E, una severidad fuera de 1-5 y la evaluación a medias", async () => {
    const mala = (extra: object) =>
      admin.post(`${I}/lineas-base`).send({ proceso_actividad: "Mala", items: [item(extra)] });
    expect((await mala({ prob_inicial: "F" })).status).toBe(400);
    expect((await mala({ sev_inicial: 6 })).status).toBe(400);
    expect((await mala({ sev_residual: 0 })).status).toBe(400);
    expect((await mala({ prob_residual: undefined })).status).toBe(400);
    // el formato viejo (1-4) ya no se acepta
    const vieja = await admin.post(`${I}/lineas-base`).send({
      proceso_actividad: "Vieja",
      items: [
        {
          etapa_actividad: "E",
          peligro: "P",
          riesgo: "R",
          probabilidad: 2,
          severidad: 3,
          medidas_control: "M",
        },
      ],
    });
    expect(vieja.status).toBe(400);
  });

  it("un IPERC de oficina con texto libre guarda su evaluación calculada", async () => {
    const r = await admin.post(I).send({ area_frente: "Taller", items: [item()] });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.items[0]).toMatchObject({
      ranking_inicial: 5,
      banda_inicial: "A",
      ranking_residual: 17,
    });
    const g = await admin.get(`${I}/${r.body.id}`);
    expect(g.body.items[0]).toMatchObject({ banda_inicial: "A", banda_residual: "B" });
  });

  it("la línea base vieja queda «por re-evaluar» y no se ofrece para llenar en el celular", async () => {
    const lista = await admin.get(`${I}/lineas-base`);
    const vieja = lista.body.data.find((b: { id: number }) => b.id === baseViejaId);
    expect(vieja.por_reevaluar).toBe(true);
    const nueva = lista.body.data.find(
      (b: { proceso_actividad: string }) => b.proceso_actividad === "Nueva 5×5"
    );
    expect(nueva.por_reevaluar).toBe(false);

    const para = await conductor.get(`${I}/para-llenar`);
    expect(para.status).toBe(200);
    expect(para.body.data.map((b: { id: number }) => b.id)).not.toContain(baseViejaId);
  });

  it("un IPERC que parte de una línea base vieja se rechaza con el motivo", async () => {
    const r = await admin.post(I).send({
      area_frente: "Cantera",
      linea_base_id: baseViejaId,
      items: [{ linea_base_item_id: itemViejoIds[0] }],
    });
    expect(r.status).toBe(400);
    expect(JSON.stringify(r.body)).toMatch(/re-evaluar/);
  });

  it("el conductor no re-evalúa; la oficina sí, y todos los ítems a la vez", async () => {
    const cuerpo = { items: itemViejoIds.map((id) => ({ id, ...eval5x5 })) };
    const no = await conductor.patch(`${I}/lineas-base/${baseViejaId}/evaluacion`).send(cuerpo);
    expect(no.status).toBe(403);

    // faltan ítems, o sobra uno ajeno → 400 y no se toca nada
    const incompleta = await admin
      .patch(`${I}/lineas-base/${baseViejaId}/evaluacion`)
      .send({ items: [{ id: itemViejoIds[0], ...eval5x5 }] });
    expect(incompleta.status).toBe(400);
    const ajena = await admin.patch(`${I}/lineas-base/${baseViejaId}/evaluacion`).send({
      items: [
        { id: itemViejoIds[0], ...eval5x5 },
        { id: 999999999, ...eval5x5 },
      ],
    });
    expect(ajena.status).toBe(400);
    const sigue = await admin.get(`${I}/lineas-base/${baseViejaId}`);
    expect(sigue.body.estado).toBe("aprobado");
    expect(sigue.body.items[0].prob_inicial).toBeNull();

    const ok = await admin.patch(`${I}/lineas-base/${baseViejaId}/evaluacion`).send(cuerpo);
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(ok.body.estado).toBe("borrador");
    const hecha = await admin.get(`${I}/lineas-base/${baseViejaId}`);
    expect(hecha.body.estado).toBe("borrador");
    expect(hecha.body.aprobado_por).toBeNull();
    expect(hecha.body.items[0]).toMatchObject({ ranking_inicial: 5, banda_inicial: "A" });
    // la evaluación vieja se conserva para consulta
    expect(hecha.body.items[0].probabilidad).toBe(2);
  });

  it("al aprobarla de nuevo se ofrece para llenar, con la evaluación; y ya evaluada no se reabre", async () => {
    const ap = await admin
      .patch(`${I}/lineas-base/${baseViejaId}/estado`)
      .send({ estado: "aprobado" });
    expect(ap.status, JSON.stringify(ap.body)).toBe(200);

    const para = await conductor.get(`${I}/para-llenar`);
    const base = para.body.data.find((b: { id: number }) => b.id === baseViejaId);
    expect(base.items[0]).toMatchObject({
      banda_inicial: "A",
      banda_residual: "B",
      ranking_residual: 17,
    });

    const otra = await admin
      .patch(`${I}/lineas-base/${baseViejaId}/evaluacion`)
      .send({ items: itemViejoIds.map((id) => ({ id, ...eval5x5 })) });
    expect(otra.status).toBe(409);
  });

  it("un IPERC del celular sobre esa línea base guarda la evaluación de la línea base", async () => {
    const r = await conductor.post(I).send({
      origen: "celular",
      area_frente: "Cantera",
      ...cabeceraDelCelular(),
      linea_base_id: baseViejaId,
      items: itemViejoIds.map((id) => ({
        linea_base_item_id: id,
        comprendido: true,
        // lo que el celular mande de evaluación se ignora: vale la de la línea base aprobada
        prob_inicial: "E",
        sev_inicial: 5,
      })),
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.items[0]).toMatchObject({
      prob_inicial: "B",
      sev_inicial: 2,
      banda_inicial: "A",
    });
  });
});
