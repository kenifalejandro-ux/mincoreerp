/** tests/turnos-jornada-api.test.ts
 *
 * El horario de los turnos (Mantenimiento → Configuración) y la jornada que pasa la medianoche, contra la base
 * (#813): quién lo guarda, qué se rechaza, que no se cruce entre empresas, que el resumen junte el turno noche en el
 * día en que empezó y que «mi jornada abierta» sea la propia.
 */
import request from "supertest";
import { describe, it, expect, afterAll, beforeAll } from "vitest";

import { app, crearTenantDePrueba, borrarTenantDePrueba, dniUnico, idUnico } from "./helpers";
import { MODULOS } from "../src/modules/registry";
import { closeDatabase, withTenant } from "../src/server/config/database";
import { env } from "../src/server/config/env";
import { jornadaAbiertaDe, jornadasDelDia } from "../src/server/services/resumenJornada.service";

const BEARER = `Bearer ${env.platformAdminToken}`;
const PASSWORD = "ClaveDePrueba123";
const T = "/api/erp/jornada/turnos";
const M = "/api/erp/mantenimiento/turnos";
const SANO = ["si", "no", "no", "no", "no", "no", "no", "si"].map((respuesta) => ({ respuesta }));
const NOCHE = { nombre: "Noche", inicio: "18:00", fin: "06:00" };
const DIA = { nombre: "Día", inicio: "06:00", fin: "18:00" };
const PARTES = { fatiga: true, checklists: true, iperc: false, unidades: false };

type Agente = ReturnType<typeof request.agent>;
const lima = (diaHora: string) => new Date(`${diaHora}:00-05:00`);

describe("turnos de la jornada", () => {
  const tenants: string[] = [];
  let tenantId: string;
  let admin: Agente;
  let otraEmpresa: Agente;
  let conductor: { ag: Agente; id: string };

  const empresa = async () => {
    const e = await crearTenantDePrueba(PASSWORD);
    tenants.push(e.tenant.id);
    const r = await request(app)
      .put(`/api/platform/tenants/${e.tenant.id}/modulos`)
      .set("Authorization", BEARER)
      .send({
        configuraciones: MODULOS.map((m) => ({
          modulo: m.id,
          estado: ["checklists", "fatiga", "mantenimiento"].includes(m.id)
            ? "habilitado"
            : "deshabilitado",
        })),
      });
    expect(r.status).toBe(200);
    const ag = request.agent(app);
    const login = await ag
      .post("/api/auth/login")
      .send({ tenantSlug: e.tenant.slug, email: e.usuario.email, password: PASSWORD });
    expect(login.status).toBe(200);
    return { e, ag };
  };

  beforeAll(async () => {
    const propia = await empresa();
    tenantId = propia.e.tenant.id;
    admin = propia.ag;
    otraEmpresa = (await empresa()).ag;

    const dni = dniUnico();
    const alta = await admin
      .post("/api/erp/usuarios")
      .send({ nombre: "Conductor Noche", dni, password: PASSWORD, rol: "conductor_mina" });
    expect(alta.status, JSON.stringify(alta.body)).toBe(201);
    const ag = request.agent(app);
    const login = await ag
      .post("/api/auth/login")
      .send({ tenantSlug: propia.e.tenant.slug, identificador: dni, password: PASSWORD });
    expect(login.status).toBe(200);
    conductor = { ag, id: alta.body.id as string };

    const plantilla = await admin
      .post("/api/erp/checklists/plantillas")
      .send({ nombre: idUnico("Pre-uso"), items: [{ descripcion: "Frenos", critica: false }] });
    expect(plantilla.status).toBe(201);
    const fatiga = await ag.post("/api/erp/fatiga").send({ licencia: "A-IIb", respuestas: SANO });
    expect(fatiga.status, JSON.stringify(fatiga.body)).toBe(201);
    const checklist = await ag.post("/api/erp/checklists").send({
      activo_texto: "Volquete de prueba",
      plantilla_id: Number(plantilla.body.id),
      items: [{ descripcion: "Frenos", estado: "bien" }],
    });
    expect(checklist.status, JSON.stringify(checklist.body)).toBe(201);
    // Un turno noche de hace días: la fatiga antes de la medianoche y el checklist después.
    await withTenant(tenantId, async (client) => {
      await client.query(`UPDATE fatiga_registros SET creado_en = $1 WHERE tenant_id = $2`, [
        lima("2026-03-02T17:40"),
        tenantId,
      ]);
      // Los ítems apuntan también a la hora del checklist: se quitan para poder moverla.
      await client.query(`DELETE FROM checklist_items WHERE tenant_id = $1`, [tenantId]);
      await client.query(`UPDATE checklists SET creado_en = $1 WHERE tenant_id = $2`, [
        lima("2026-03-03T00:15"),
        tenantId,
      ]);
    });
  }, 240_000);

  afterAll(async () => {
    for (const id of tenants) await borrarTenantDePrueba(id);
    await closeDatabase();
  }, 60_000);

  const crear = async (nombre: string) => {
    const r = await admin.post(M).send({ nombre });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return r.body.id as number;
  };
  const horario = (ag: Agente, id: number, inicio: string | null, fin: string | null) =>
    ag.put(`${M}/${id}/horario`).send({ inicio, fin });
  let idNoche: number;

  it("solo el administrador pone las horas; el conductor las lee", async () => {
    idNoche = await crear("Noche");
    const idDia = await crear("Día");
    await crear("Sin horas");
    // Un turno recién creado no tiene horario y la jornada todavía no lo usa.
    expect((await conductor.ag.get(T)).body.data).toEqual([]);

    expect((await horario(conductor.ag, idDia, DIA.inicio, DIA.fin)).status).toBe(403);
    expect((await horario(admin, idNoche, NOCHE.inicio, NOCHE.fin)).status).toBe(200);
    expect((await horario(admin, idDia, DIA.inicio, DIA.fin)).status).toBe(200);
    // Salen ordenados por la hora de entrada y sin el turno que no tiene horas.
    expect((await conductor.ag.get(T)).body.data).toEqual([DIA, NOCHE]);
    const lista = (await admin.get(M)).body as { nombre: string; inicio: string | null }[];
    expect(lista.map((t) => [t.nombre, t.inicio])).toEqual([
      ["Día", "06:00"],
      ["Noche", "18:00"],
      ["Sin horas", null],
    ]);
  });

  it("no se cruza entre empresas", async () => {
    expect((await otraEmpresa.get(T)).body.data).toEqual([]);
    expect((await horario(otraEmpresa, idNoche, "01:00", "02:00")).status).toBe(404);
    expect((await conductor.ag.get(T)).body.data).toEqual([DIA, NOCHE]);
  });

  it.each([
    ["hora mal escrita", "25:00", "06:00"],
    ["empieza y termina a la misma hora", "06:00", "06:00"],
    ["falta la salida", "06:00", null],
    ["falta la entrada", null, "18:00"],
  ])("rechaza: %s", async (_caso, inicio, fin) => {
    expect((await horario(admin, idNoche, inicio, fin)).status).toBe(400);
  });

  it("el turno noche sale entero en el día en que empezó, no partido", async () => {
    const del = (fecha: string) =>
      withTenant(tenantId, (client) => jornadasDelDia(client, tenantId, fecha, null, PARTES));
    const [jornada] = await del("2026-03-02");
    expect(jornada.fatiga).toHaveLength(1);
    expect(jornada.checklists).toHaveLength(1);
    expect(await del("2026-03-03")).toEqual([]);
  });

  it("«mi jornada abierta» sigue pasada la medianoche y se cierra 3 horas después del turno", async () => {
    const a = (ahora: string) =>
      withTenant(tenantId, (client) =>
        jornadaAbiertaDe(client, tenantId, conductor.id, PARTES, lima(ahora))
      );
    const deNoche = await a("2026-03-03T08:00");
    expect(deNoche.fecha).toBe("2026-03-02");
    expect(deNoche.hasta).toBe(lima("2026-03-03T09:00").toISOString());
    expect(deNoche.jornada?.checklists).toHaveLength(1);
    expect(await a("2026-03-03T09:00")).toEqual({
      fecha: "2026-03-03",
      hasta: null,
      jornada: null,
    });
  });

  it("quitar las horas deja el turno y vuelve a la regla sin horarios", async () => {
    expect((await horario(admin, idNoche, null, null)).status).toBe(200);
    expect((await conductor.ag.get(T)).body.data).toEqual([DIA]);
    const lista = (await admin.get(M)).body as { nombre: string }[];
    expect(lista.map((t) => t.nombre)).toContain("Noche");
  });
});
