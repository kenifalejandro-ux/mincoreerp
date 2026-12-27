/** tests/iperc-celular.test.ts
 *
 * El IPERC que el conductor y el líder de mina llenan en el celular (#771, primer corte):
 *  · El conductor recibe el módulo; el servidor le da solo lo suyo y no le deja armar uno a mano.
 *  · Parte de una línea base APROBADA, con cada peligro «comprendido»: sin huecos, sin texto libre.
 *  · La firma del trabajador es de quien lo llenó; el IPERC no se aprueba hasta que la tiene.
 *  · El líder aprueba el de su gente (no el suyo); SSOMA crea y aprueba las líneas base.
 */
import request from "supertest";
import { describe, it, expect, afterAll, beforeAll } from "vitest";

import { app, crearTenantDePrueba, borrarTenantDePrueba, dniUnico } from "./helpers";
import { cabeceraDelCelular } from "./iperc-cabecera-fixture";
import { MODULOS } from "../src/modules/registry";
import { closeDatabase } from "../src/server/config/database";
import { env } from "../src/server/config/env";

const BEARER = `Bearer ${env.platformAdminToken}`;
const PASSWORD = "ClaveDePrueba123";
const I = "/api/erp/iperc";
const ORIGEN = "http://localhost:5173";
const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jEA0AAAAASUVORK5CYII=";

type Agente = ReturnType<typeof request.agent>;

describe("IPERC en el celular", () => {
  let tenantId: string;
  let slug: string;
  let admin: Agente;
  let conductor: Agente;
  let otroConductor: Agente;
  let lider: Agente;
  let liderSinAlcance: Agente;
  let ssoma: Agente;
  let loginConductor: { usuario: { modulosPermitidos: string[] } };
  let baseId: number;
  let itemIds: number[];
  let baseBorradorId: number;
  let otraBaseItemId: number;

  const persona = async (rol: string, nombre: string) => {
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
    return { ag, id: alta.body.id as string, login: login.body };
  };
  const crearBase = async (quien: Agente, nombre: string) => {
    const r = await quien.post(`${I}/lineas-base`).send({
      proceso_actividad: nombre,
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
          medidas_control: "Casco y distancia",
        },
        {
          etapa_actividad: "Transporte",
          peligro: "Vía resbaladiza",
          riesgo: "Vuelco",
          prob_inicial: "B",
          sev_inicial: 4,
          prob_residual: "D",
          sev_residual: 5,
          medidas_control: "Velocidad máxima",
        },
      ],
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return r.body.id as number;
  };
  const llenar = (quien: Agente, extra: object = {}) =>
    quien.post(I).send({
      origen: "celular",
      area_frente: "Cantera",
      ...cabeceraDelCelular(),
      linea_base_id: baseId,
      items: itemIds.map((id) => ({ linea_base_item_id: id, comprendido: true })),
      ...extra,
    });
  const firmar = (quien: Agente, id: number) =>
    quien
      .post(`/api/erp/firmas/registros/iperc/${id}/dibujada`)
      .set("Origin", ORIGEN)
      .send({ firmaPng: PNG });

  beforeAll(async () => {
    const e = await crearTenantDePrueba(PASSWORD);
    tenantId = e.tenant.id;
    slug = e.tenant.slug;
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
      .send({ tenantSlug: slug, email: e.usuario.email, password: PASSWORD });
    expect(login.status).toBe(200);

    const c1 = await persona("conductor_mina", "Conductor Uno");
    const c2 = await persona("conductor_mina", "Conductor Dos");
    const l1 = await persona("leader_mina", "Líder Uno");
    const l2 = await persona("leader_mina2", "Líder Dos");
    conductor = c1.ag;
    loginConductor = c1.login;
    otroConductor = c2.ag;
    lider = l1.ag;
    liderSinAlcance = l2.ag;
    ssoma = (await persona("supervisor_ssoma", "Ing. SSOMA")).ag;
    const alcance = await admin
      .put(`/api/erp/mantenimiento/lideres/${l1.id}/alcance`)
      .send({ reglas: [{ tipo: "persona", id: c1.id }] });
    expect(alcance.status, JSON.stringify(alcance.body)).toBe(200);

    baseId = await crearBase(admin, "Carguío y transporte");
    const ap = await admin.patch(`${I}/lineas-base/${baseId}/estado`).send({ estado: "aprobado" });
    expect(ap.status, JSON.stringify(ap.body)).toBe(200);
    const detalle = await admin.get(`${I}/lineas-base/${baseId}`);
    itemIds = detalle.body.items.map((i: { id: number }) => i.id);
    baseBorradorId = await crearBase(admin, "Sin aprobar");
    otraBaseItemId = (await admin.get(`${I}/lineas-base/${baseBorradorId}`)).body.items[0].id;
  }, 240_000);

  afterAll(async () => {
    await borrarTenantDePrueba(tenantId);
    await closeDatabase();
  }, 60_000);

  it("el conductor de mina recibe el módulo IPERC", () => {
    expect(loginConductor.usuario.modulosPermitidos).toContain("iperc");
  });

  it("para llenar: solo las líneas base aprobadas, con sus peligros", async () => {
    const r = await conductor.get(`${I}/para-llenar`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.data.map((b: { id: number }) => b.id)).toEqual([baseId]);
    expect(r.body.data[0].items).toHaveLength(2);
    expect(r.body.data[0].items[0].peligro).toBe("Caída de rocas");
  });

  it("SSOMA crea y aprueba líneas base; el conductor no", async () => {
    const id = await crearBase(ssoma, "Hecha por SSOMA");
    const ok = await ssoma.patch(`${I}/lineas-base/${id}/estado`).send({ estado: "aprobado" });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    const no = await conductor.post(`${I}/lineas-base`).send({ proceso_actividad: "x", items: [] });
    expect(no.status).toBe(403);
  });

  it("el conductor llena su IPERC desde una línea base aprobada y lo ve solo él", async () => {
    const r = await llenar(conductor, { iniciado_en: new Date(Date.now() - 90_000).toISOString() });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.origen).toBe("celular");
    expect(r.body.estado).toBe("borrador");
    expect(r.body.items.every((i: { comprendido: boolean }) => i.comprendido)).toBe(true);
    // Los textos salen de la línea base, no de lo que mande el celular.
    expect(r.body.items[0].peligro).toBe("Caída de rocas");

    const suyo = await conductor.get(I);
    expect(suyo.body.data.map((x: { id: number }) => x.id)).toContain(r.body.id);
    const fila = suyo.body.data.find((x: { id: number }) => x.id === r.body.id);
    expect(fila.firmada_en).toBeNull();
    expect(fila.iniciado_en).toBeTruthy();
    const ajeno = await otroConductor.get(`${I}/${r.body.id}`);
    expect(ajeno.status).toBe(404);
  });

  it("no deja huecos ni armar uno a mano: peligro sin marcar, ítem ajeno, línea base sin aprobar, origen oficina", async () => {
    const sinMarcar = await llenar(conductor, {
      items: [
        { linea_base_item_id: itemIds[0], comprendido: true },
        { linea_base_item_id: itemIds[1] },
      ],
    });
    expect(sinMarcar.status).toBe(400);
    const ajeno = await llenar(conductor, {
      items: [{ linea_base_item_id: otraBaseItemId, comprendido: true }],
    });
    expect(ajeno.status, JSON.stringify(ajeno.body)).toBe(400);
    const sinAprobar = await llenar(conductor, {
      linea_base_id: baseBorradorId,
      items: [{ linea_base_item_id: otraBaseItemId, comprendido: true }],
    });
    expect(sinAprobar.status, JSON.stringify(sinAprobar.body)).toBe(400);
    const aMano = await conductor.post(I).send({
      origen: "celular",
      area_frente: "Cantera",
      items: [
        {
          etapa_actividad: "a",
          peligro: "b",
          riesgo: "c",
          prob_inicial: "A",
          sev_inicial: 1,
          prob_residual: "C",
          sev_residual: 2,
          medidas_control: "d",
          comprendido: true,
        },
      ],
    });
    expect(aMano.status).toBe(400);
    const oficina = await conductor.post(I).send({
      area_frente: "Cantera",
      items: itemIds.map((id) => ({ linea_base_item_id: id })),
    });
    expect(oficina.status).toBe(403);
  });

  it("un reintento con el mismo cliente_uuid no duplica", async () => {
    const cliente_uuid = "5b0d3d5e-5d0b-4a39-9d2b-7d7b9e1f2a10";
    const a = await llenar(conductor, { cliente_uuid });
    const b = await llenar(conductor, { cliente_uuid });
    expect(a.status).toBe(201);
    expect(b.status).toBe(200);
    expect(b.body.id).toBe(a.body.id);
  });

  it("no se aprueba sin la firma de quien lo llenó; con ella, el líder de su gente sí, y no el suyo", async () => {
    const hecho = await llenar(conductor);
    const id = hecho.body.id as number;

    const sinFirma = await lider.patch(`${I}/${id}/estado`).send({ estado: "aprobado" });
    expect(sinFirma.status, JSON.stringify(sinFirma.body)).toBe(409);
    expect(sinFirma.body.message).toContain("firmado");

    // La firma que cuenta es la de quien lo llenó, no la de otro.
    const ajena = await firmar(otroConductor, id);
    expect(ajena.status).toBeLessThan(500);
    const aunSinFirma = await lider.patch(`${I}/${id}/estado`).send({ estado: "aprobado" });
    expect(aunSinFirma.status).toBe(409);

    const firma = await firmar(conductor, id);
    expect(firma.status, JSON.stringify(firma.body)).toBeLessThan(300);
    const lista = await conductor.get(I);
    expect(lista.body.data.find((x: { id: number }) => x.id === id).firmada_en).toBeTruthy();

    const sinAlcance = await liderSinAlcance
      .patch(`${I}/${id}/estado`)
      .send({ estado: "aprobado" });
    expect(sinAlcance.status).toBe(404);
    // Quien autoriza la tarea también firma: sin su firma el IPERC no se aprueba.
    const sinFirmaDelLider = await lider.patch(`${I}/${id}/estado`).send({ estado: "aprobado" });
    expect(sinFirmaDelLider.status, JSON.stringify(sinFirmaDelLider.body)).toBe(409);
    expect(sinFirmaDelLider.body.message).toContain("Firma el IPERC antes de aprobarlo");
    const firmaDelLider = await firmar(lider, id);
    expect(firmaDelLider.status, JSON.stringify(firmaDelLider.body)).toBeLessThan(300);
    const ok = await lider.patch(`${I}/${id}/estado`).send({ estado: "aprobado" });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
  });

  it("el líder llena el suyo; lo aprueba SSOMA y no él mismo", async () => {
    const mio = await llenar(lider);
    expect(mio.status, JSON.stringify(mio.body)).toBe(201);
    const propio = await lider.patch(`${I}/${mio.body.id}/estado`).send({ estado: "aprobado" });
    expect(propio.status).toBe(403);
    const firma = await firmar(lider, mio.body.id);
    expect(firma.status, JSON.stringify(firma.body)).toBeLessThan(300);
    const firmaDeSsoma = await firmar(ssoma, mio.body.id);
    expect(firmaDeSsoma.status, JSON.stringify(firmaDeSsoma.body)).toBeLessThan(300);
    const ok = await ssoma.patch(`${I}/${mio.body.id}/estado`).send({ estado: "aprobado" });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
  });
});
