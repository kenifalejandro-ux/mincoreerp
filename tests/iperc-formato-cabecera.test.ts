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
} from "../src/modules/iperc/formatoSic013";
import { MODULOS } from "../src/modules/registry";
import { closeDatabase } from "../src/server/config/database";
import { env } from "../src/server/config/env";
import { app, crearTenantDePrueba, borrarTenantDePrueba, dniUnico } from "./helpers";
import { cabeceraDelCelular, verificacionCompleta } from "./iperc-cabecera-fixture";

const BEARER = `Bearer ${env.platformAdminToken}`;
const PASSWORD = "ClaveDePrueba123";
const I = "/api/erp/iperc";

describe("Formato SIC-013: el catálogo", () => {
  it("trae los conceptos del papel: 15 de EPP, 4, 3 y 9 de PETAR", () => {
    const por = Object.fromEntries(GRUPOS_SIEMPRE.map((g) => [g.id, g.conceptos.length]));
    expect(por).toEqual({ epp: 15, orden_limpieza: 4, herramientas_equipos: 3 });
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
    expect(faltanPorVerificar(undefined, false)).toBe(22);
    expect(faltanPorVerificar(undefined, true)).toBe(31);
    expect(faltanPorVerificar(verificacionCompleta(false), false)).toBe(0);
    expect(faltanPorVerificar(verificacionCompleta(false), true)).toBe(9);
    expect(faltanPorVerificar(verificacionCompleta(true, false), true)).toBe(0);
    expect(gruposAResponder(false).map((g) => g.id)).not.toContain("petar");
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
    ]);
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
  });
});
