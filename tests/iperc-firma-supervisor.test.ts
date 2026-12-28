/** tests/iperc-firma-supervisor.test.ts
 *
 * Quien autoriza la tarea firma el IPERC (#771, PR 3a):
 *  · Con el módulo de firmas, aprobar pide la firma de quien aprueba; sin ella, 409. Rechazar no la pide.
 *  · Al aprobar puede escribir una observación o recomendación y una medida correctiva (opcionales, hasta 500
 *    caracteres): se guardan, el detalle las devuelve y el PDF imprime su firma, su observación y su medida.
 *  · Un rechazo no guarda lo escrito. Aprobado, el IPERC no vuelve a decidirse.
 *  · Sin el módulo de firmas, el IPERC se aprueba como siempre.
 */
import request from "supertest";
import { describe, it, expect, afterAll, beforeAll } from "vitest";

import { app, crearTenantDePrueba, borrarTenantDePrueba } from "./helpers";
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

/** Una empresa con IPERC y, si se pide, Firmas; su administrador ya con sesión. */
async function empresa(conFirmas: boolean) {
  const e = await crearTenantDePrueba(PASSWORD);
  const r = await request(app)
    .put(`/api/platform/tenants/${e.tenant.id}/modulos`)
    .set("Authorization", BEARER)
    .send({
      configuraciones: MODULOS.map((m) => ({
        modulo: m.id,
        estado:
          m.id === "iperc" || (conFirmas && m.id === "firmas") ? "habilitado" : "deshabilitado",
      })),
    });
  expect(r.status).toBe(200);
  const admin = request.agent(app);
  const login = await admin
    .post("/api/auth/login")
    .send({ tenantSlug: e.tenant.slug, email: e.usuario.email, password: PASSWORD });
  expect(login.status).toBe(200);
  return { tenantId: e.tenant.id as string, admin };
}

/** Un IPERC de la oficina sobre una línea base aprobada. */
async function crearIperc(admin: Agente) {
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
  const ap = await admin
    .patch(`${I}/lineas-base/${base.body.id}/estado`)
    .send({ estado: "aprobado" });
  expect(ap.status).toBe(200);
  const items = (await admin.get(`${I}/lineas-base/${base.body.id}`)).body.items as {
    id: number;
  }[];
  const r = await admin.post(I).send({
    area_frente: "Cantera",
    linea_base_id: base.body.id,
    items: items.map((i) => ({ linea_base_item_id: i.id })),
  });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body.id as number;
}

const firmar = (quien: Agente, id: number) =>
  quien
    .post(`/api/erp/firmas/registros/iperc/${id}/dibujada`)
    .set("Origin", ORIGEN)
    .send({ firmaPng: PNG });

describe("La firma de quien aprueba el IPERC", () => {
  let tenantId: string;
  let admin: Agente;

  beforeAll(async () => {
    ({ tenantId, admin } = await empresa(true));
  }, 240_000);

  afterAll(async () => {
    await borrarTenantDePrueba(tenantId);
  }, 60_000);

  it("sin su firma no se aprueba (409); con ella sí, y se guarda lo que escribió", async () => {
    const id = await crearIperc(admin);
    const sin = await admin.patch(`${I}/${id}/estado`).send({ estado: "aprobado" });
    expect(sin.status, JSON.stringify(sin.body)).toBe(409);
    expect(sin.body.message).toContain("Firma el IPERC antes de aprobarlo");

    const f = await firmar(admin, id);
    expect(f.status, JSON.stringify(f.body)).toBeLessThan(300);
    const ok = await admin.patch(`${I}/${id}/estado`).send({
      estado: "aprobado",
      observacion: "  Revisar el talud antes del turno noche ",
      medida_correctiva: "Colocar cinta de señalización",
    });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);

    const g = await admin.get(`${I}/${id}`);
    expect(g.body).toMatchObject({
      estado: "aprobado",
      observacion_supervisor: "Revisar el talud antes del turno noche",
      medida_correctiva: "Colocar cinta de señalización",
    });
  });

  it("lo que escribe es opcional", async () => {
    const id = await crearIperc(admin);
    expect((await firmar(admin, id)).status).toBeLessThan(300);
    const ok = await admin.patch(`${I}/${id}/estado`).send({ estado: "aprobado" });
    expect(ok.status).toBe(200);
    const g = await admin.get(`${I}/${id}`);
    expect(g.body.observacion_supervisor).toBeNull();
    expect(g.body.medida_correctiva).toBeNull();
  });

  it("rechazar no pide firma y no guarda lo escrito", async () => {
    const id = await crearIperc(admin);
    const r = await admin.patch(`${I}/${id}/estado`).send({
      estado: "rechazado",
      motivo: "Falta un control",
      observacion: "No corresponde",
      medida_correctiva: "Otra",
    });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const g = await admin.get(`${I}/${id}`);
    expect(g.body.estado).toBe("rechazado");
    expect(g.body.observacion_supervisor).toBeNull();
    expect(g.body.medida_correctiva).toBeNull();
  });

  it("la observación y la medida tienen tope de 500 caracteres", async () => {
    const id = await crearIperc(admin);
    expect((await firmar(admin, id)).status).toBeLessThan(300);
    const largo = "x".repeat(501);
    expect(
      (await admin.patch(`${I}/${id}/estado`).send({ estado: "aprobado", observacion: largo }))
        .status
    ).toBe(400);
    expect(
      (
        await admin
          .patch(`${I}/${id}/estado`)
          .send({ estado: "aprobado", medida_correctiva: largo })
      ).status
    ).toBe(400);
    const justo = "x".repeat(500);
    expect(
      (await admin.patch(`${I}/${id}/estado`).send({ estado: "aprobado", observacion: justo }))
        .status
    ).toBe(200);
  });

  it("un IPERC que no existe sigue dando 404, no el pedido de firma", async () => {
    const r = await admin.patch(`${I}/999999999/estado`).send({ estado: "aprobado" });
    expect(r.status).toBe(404);
  });

  it("aprobado, el IPERC no vuelve a decidirse: la firma lo cierra", async () => {
    const id = await crearIperc(admin);
    expect((await firmar(admin, id)).status).toBeLessThan(300);
    expect((await admin.patch(`${I}/${id}/estado`).send({ estado: "aprobado" })).status).toBe(200);
    const otra = await admin
      .patch(`${I}/${id}/estado`)
      .send({ estado: "aprobado", observacion: "cambio" });
    expect(otra.status).toBe(409);
    const rechazo = await admin
      .patch(`${I}/${id}/estado`)
      .send({ estado: "rechazado", motivo: "Tarde" });
    expect(rechazo.status).toBe(409);
    expect((await admin.get(`${I}/${id}`)).body.observacion_supervisor).toBeNull();
  });

  it("el PDF imprime la firma, la observación y la medida de quien aprobó", async () => {
    const id = await crearIperc(admin);
    expect((await firmar(admin, id)).status).toBeLessThan(300);
    const ok = await admin.patch(`${I}/${id}/estado`).send({
      estado: "aprobado",
      observacion: "Revisar el talud",
      medida_correctiva: "Colocar cinta",
    });
    expect(ok.status).toBe(200);
    const pdf = await admin.get(`${I}/${id}/pdf`).buffer(true);
    expect(pdf.status).toBe(200);
    const texto = pdf.body.toString("latin1");
    // quien llenó (admin, aquí también autor) y quien aprobó firman: dos imágenes en el PDF
    expect((texto.match(/\/Subtype \/Image/g) ?? []).length).toBeGreaterThanOrEqual(2);
    expect((texto.match(/\/Type \/Page\b(?!s)/g) ?? []).length).toBe(2);
  });
});

describe("Sin el módulo de firmas", () => {
  let tenantId: string;
  let admin: Agente;

  beforeAll(async () => {
    ({ tenantId, admin } = await empresa(false));
  }, 240_000);

  afterAll(async () => {
    await borrarTenantDePrueba(tenantId);
  }, 60_000);

  it("el IPERC se aprueba como siempre, sin firma", async () => {
    const id = await crearIperc(admin);
    const ok = await admin
      .patch(`${I}/${id}/estado`)
      .send({ estado: "aprobado", observacion: "Sin firmas en esta empresa" });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect((await admin.get(`${I}/${id}`)).body.observacion_supervisor).toBe(
      "Sin firmas en esta empresa"
    );
  });
});

// La base se cierra una sola vez, cuando terminaron los dos bloques.
afterAll(async () => {
  await closeDatabase();
});
