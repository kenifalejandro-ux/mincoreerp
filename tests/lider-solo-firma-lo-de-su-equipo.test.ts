/** tests/lider-solo-firma-lo-de-su-equipo.test.ts
 *
 * Recorrido del líder de mina:
 *  · Solo firma lo de su equipo: la fatiga, el IPERC y la orden de otro responden 404 y no dejan firma. Lo suyo, lo de
 *    su gente, lo de sus unidades y el IPERC en que lo eligieron firmante, sí. A los demás perfiles no les cambia nada.
 *  · «¿Tengo equipo?»: se lo dice la API, y al asignárselo se avisa en vivo.
 * (La firma del checklist está en checklists-firma-lider.test.ts.)
 */
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { app, borrarTenantDePrueba, crearTenantDePrueba, dniUnico } from "./helpers";
import { cabeceraDelCelular } from "./iperc-cabecera-fixture";
import { MODULOS } from "../src/modules/registry";
import { closeDatabase, withTenant } from "../src/server/config/database";
import { env } from "../src/server/config/env";

const PASSWORD = "ClaveDePrueba123";
const I = "/api/erp/iperc";
const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jEA0AAAAASUVORK5CYII=";
/** Las 8 respuestas de quien está apto. */
const SANO = ["si", "no", "no", "no", "no", "no", "no", "si"].map((respuesta) => ({ respuesta }));

type Agente = ReturnType<typeof request.agent>;
type Persona = { ag: Agente; id: string };

describe("El líder de mina firma solo lo de su equipo", () => {
  let tenantId: string;
  let slug: string;
  let admin: Agente;
  let lider: Persona;
  let conductor: Persona;
  let ajeno: Persona;
  let ssoma: Persona;
  let unidadSuya: number;
  let unidadAjena: number;
  let baseId: number;
  let itemId: number;

  const persona = async (rol: string, nombre: string): Promise<Persona> => {
    const dni = dniUnico();
    const alta = await admin
      .post("/api/erp/usuarios")
      .send({ nombre, dni, password: PASSWORD, rol });
    expect(alta.status, JSON.stringify(alta.body)).toBe(201);
    const ag = request.agent(app);
    const login = await ag
      .post("/api/auth/login")
      .send({ tenantSlug: slug, identificador: dni, password: PASSWORD });
    expect(login.status, JSON.stringify(login.body)).toBe(200);
    return { ag, id: alta.body.id as string };
  };
  const alcance = async (reglas: object[]) => {
    const r = await admin
      .put(`/api/erp/mantenimiento/lideres/${lider.id}/alcance`)
      .send({ reglas });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
  };
  const firmar = async (quien: Persona, tipo: string, id: number | string) =>
    (
      await quien.ag
        .post(`/api/erp/firmas/registros/${tipo}/${id}/dibujada`)
        .set("Origin", "http://localhost:5173")
        .send({ firmaPng: PNG })
    ).status;
  const firmas = async (tipo: string, id: number) =>
    withTenant(tenantId, async (c) => {
      const r = await c.query(
        `SELECT 1 FROM firmas_registros WHERE tenant_id = $1 AND registro_tipo = $2 AND registro_id = $3`,
        [tenantId, tipo, String(id)]
      );
      return r.rowCount;
    });
  const unaFila = (texto: string, params: unknown[]) =>
    withTenant(tenantId, async (c) =>
      Number((await c.query<{ id: string }>(texto, [tenantId, ...params])).rows[0].id)
    );
  const unidad = (placa: string) =>
    unaFila(
      `INSERT INTO equipos (tenant_id, placa_codigo, tipo) VALUES ($1, $2, 'Volquete') RETURNING id`,
      [placa]
    );
  const fatiga = async (quien: Persona, equipo_id?: number) => {
    const r = await quien.ag
      .post("/api/erp/fatiga")
      .send({ licencia: "A-IIb", respuestas: SANO, ...(equipo_id && { equipo_id }) });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return Number(r.body.id);
  };
  const iperc = async (quien: Persona) => {
    const r = await quien.ag.post(I).send({
      origen: "celular",
      area_frente: "Cantera",
      ...cabeceraDelCelular(),
      linea_base_id: baseId,
      items: [{ linea_base_item_id: itemId, comprendido: true }],
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return Number(r.body.id);
  };
  const orden = (equipoId: number, creadaPor: string) =>
    unaFila(
      `INSERT INTO ordenes_trabajo (tenant_id, equipo_id, titulo, creado_por)
       VALUES ($1, $2, 'Fuga de aceite', $3) RETURNING id`,
      [equipoId, creadaPor]
    );

  beforeAll(async () => {
    const e = await crearTenantDePrueba(PASSWORD);
    tenantId = e.tenant.id;
    slug = e.tenant.slug;
    const activos = ["fatiga", "firmas", "mantenimiento", "iperc", "checklists", "ordenes_trabajo"];
    const r = await request(app)
      .put(`/api/platform/tenants/${tenantId}/modulos`)
      .set("Authorization", `Bearer ${env.platformAdminToken}`)
      .send({
        configuraciones: MODULOS.map((m) => ({
          modulo: m.id,
          estado: activos.includes(m.id) ? "habilitado" : "deshabilitado",
        })),
      });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    admin = request.agent(app);
    const login = await admin
      .post("/api/auth/login")
      .send({ tenantSlug: slug, email: e.usuario.email, password: PASSWORD });
    expect(login.status).toBe(200);

    lider = await persona("leader_mina", "Líder Uno");
    conductor = await persona("conductor_mina", "Conductor Uno");
    ajeno = await persona("conductor_mina", "Conductor Ajeno");
    ssoma = await persona("supervisor_ssoma", "Ing. SSOMA");
    unidadSuya = await unidad("LID-101");
    unidadAjena = await unidad("LID-202");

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
    const aprobada = await admin
      .patch(`${I}/lineas-base/${baseId}/estado`)
      .send({ estado: "aprobado" });
    expect(aprobada.status).toBe(200);
    itemId = (await admin.get(`${I}/lineas-base/${baseId}`)).body.items[0].id;
  }, 240_000);

  afterAll(async () => {
    await borrarTenantDePrueba(tenantId);
    await closeDatabase();
  }, 60_000);

  it("le dice si tiene equipo, y al asignárselo se avisa en vivo", async () => {
    const tiene = async () => {
      const r = await lider.ag.get("/api/erp/jornada/mi-equipo");
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      return r.body.con_equipo;
    };
    const avisos = () =>
      withTenant(tenantId, async (c) => {
        const r = await c.query(
          `SELECT 1 FROM eventos_tiempo_real WHERE tenant_id = $1 AND tipo = 'jornada.equipo_cambiado'`,
          [tenantId]
        );
        return r.rowCount ?? 0;
      });
    expect(await tiene()).toBe(false);
    const antes = await avisos();

    await alcance([{ tipo: "unidad", id: unidadSuya }]);
    expect(await tiene()).toBe(true);
    await alcance([{ tipo: "persona", id: conductor.id }]);
    expect(await tiene()).toBe(true);
    expect(await avisos()).toBe(antes + 2);

    // Es una pregunta de líderes.
    expect((await conductor.ag.get("/api/erp/jornada/mi-equipo")).status).toBe(403);
    expect((await admin.get("/api/erp/jornada/mi-equipo")).status).toBe(403);
  });

  describe("con un conductor y una unidad asignados", () => {
    beforeAll(() =>
      alcance([
        { tipo: "persona", id: conductor.id },
        { tipo: "unidad", id: unidadSuya },
      ])
    );

    it("fatiga: la de su conductor y la de su unidad sí; la de otro equipo no", async () => {
      const deAjeno = await fatiga(ajeno);
      expect(await firmar(lider, "fatiga_revision", deAjeno)).toBe(404);
      expect(await firmas("fatiga_revision", deAjeno)).toBe(0);
      expect(await firmar(lider, "fatiga_revision", await fatiga(conductor))).toBe(201);
      expect(await firmar(lider, "fatiga_revision", await fatiga(ajeno, unidadSuya))).toBe(201);
      // La propia la firma él; la revisión de la suya sigue siendo de SSOMA.
      const propia = await fatiga(lider);
      expect(await firmar(lider, "fatiga", propia)).toBe(201);
      expect(await firmar(ssoma, "fatiga_revision", propia)).toBe(201);
    });

    it("IPERC: el suyo, el de su conductor y el que lo eligió firmante sí; el de otro equipo no", async () => {
      const deAjeno = await iperc(ajeno);
      expect(await firmar(lider, "iperc", deAjeno)).toBe(404);
      expect(await firmas("iperc", deAjeno)).toBe(0);
      expect(await firmar(lider, "iperc", await iperc(conductor))).toBe(201);
      expect(await firmar(lider, "iperc", await iperc(lider))).toBe(201);

      const elegido = await ajeno.ag
        .put(`${I}/${deAjeno}/firmantes`)
        .send({ usuario_ids: [lider.id] });
      expect(elegido.status, JSON.stringify(elegido.body)).toBe(200);
      expect(await firmar(lider, "iperc", deAjeno)).toBe(201);
    });

    it("orden: la de su unidad y la que abrió su conductor sí; la de otra unidad no", async () => {
      const deAjeno = await orden(unidadAjena, ajeno.id);
      expect(await firmar(lider, "ot_recepcion", deAjeno)).toBe(404);
      expect(await firmas("ot_recepcion", deAjeno)).toBe(0);
      expect(await firmar(lider, "ot_recepcion", await orden(unidadSuya, ajeno.id))).toBe(201);
      expect(await firmar(lider, "ot_recepcion", await orden(unidadAjena, conductor.id))).toBe(201);
    });

    it("un registro que no existe o un número imposible es 404, no un error del servidor", async () => {
      for (const id of ["999999999", "99999999999999", "99999999999999999999", "abc", "-1"]) {
        expect(await firmar(lider, "fatiga_revision", id), id).toBe(404);
      }
    });

    it("a los demás perfiles y a los otros tipos de firma no les cambia nada", async () => {
      expect(await firmar(ssoma, "fatiga_revision", await fatiga(ajeno))).toBe(201);
      expect(await firmar(lider, "otro_registro", "ABC-1")).toBe(201);
    });
  });
});
