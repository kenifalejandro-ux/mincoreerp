import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";

import { MODULOS } from "../src/modules/registry";
import { pool, withTenant, closeDatabase } from "../src/server/config/database";
import { env } from "../src/server/config/env";
import { idUnico, app, crearTenantDePrueba, borrarTenantDePrueba, dniUnico } from "./helpers";

const PASSWORD = "ClaveDePrueba123";
const BASE = "/api/erp/firmas";
const ORIGEN_LOCAL = "http://localhost:5173";
const PNG_DE_PRUEBA =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jEA0AAAAASUVORK5CYII=";

type Empresa = Awaited<ReturnType<typeof crearTenantDePrueba>>;
type Agente = ReturnType<typeof request.agent>;

describe("Firmas digitales", () => {
  const empresas: Empresa[] = [];
  let empresaA: Empresa;
  let empresaB: Empresa;
  let adminA: Agente;
  let adminB: Agente;
  let operadorA: Agente;
  let operadorId: string;

  const habilitarFirmas = async (empresa: Empresa) => {
    const resultado = await request(app)
      .put(`/api/platform/tenants/${empresa.tenant.id}/modulos`)
      .set("Authorization", `Bearer ${env.platformAdminToken}`)
      .send({
        configuraciones: MODULOS.map((modulo) => ({
          modulo: modulo.id,
          estado: modulo.id === "firmas" ? "habilitado" : "deshabilitado",
        })),
      });
    expect(resultado.status, JSON.stringify(resultado.body)).toBe(200);
  };

  const entrar = async (empresa: Empresa, identificador: string): Promise<Agente> => {
    const agente = request.agent(app);
    const resultado = await agente
      .post("/api/auth/login")
      .send({ tenantSlug: empresa.tenant.slug, identificador, password: PASSWORD });
    expect(resultado.status, JSON.stringify(resultado.body)).toBe(200);
    return agente;
  };

  const crearFirmaDibujada = async (agente: Agente, registroId: string) =>
    agente
      .post(`${BASE}/registros/prueba/${registroId}/dibujada`)
      .set("Origin", ORIGEN_LOCAL)
      .send({ firmaPng: PNG_DE_PRUEBA });

  beforeAll(async () => {
    empresaA = await crearTenantDePrueba(PASSWORD);
    empresaB = await crearTenantDePrueba(PASSWORD);
    empresas.push(empresaA, empresaB);
    await habilitarFirmas(empresaA);
    await habilitarFirmas(empresaB);

    adminA = await entrar(empresaA, empresaA.usuario.email);
    adminB = await entrar(empresaB, empresaB.usuario.email);

    const dni = dniUnico();
    const alta = await adminA.post("/api/erp/usuarios").send({
      nombre: "Operador de firmas",
      dni,
      password: PASSWORD,
      rol: "operador",
    });
    expect(alta.status, JSON.stringify(alta.body)).toBe(201);
    operadorId = alta.body.id;
    operadorA = await entrar(empresaA, dni);

    await withTenant(empresaA.tenant.id, async (client) => {
      await client.query(
        `INSERT INTO firmas_credenciales
           (tenant_id, usuario_id, credential_id, public_key, sign_count, transports,
            credential_device_type, credential_backed_up)
         VALUES
           ($1, $2, 'credencial-admin-prueba', $3, 0, ARRAY['internal'], 'singleDevice', false),
           ($1, $4, 'credencial-operador-prueba', $3, 0, ARRAY['internal'], 'singleDevice', false)`,
        [empresaA.tenant.id, empresaA.usuario.id, Buffer.from([1]), operadorId]
      );
    });
  });

  afterAll(async () => {
    for (const empresa of empresas) await borrarTenantDePrueba(empresa.tenant.id);
    await closeDatabase();
  });

  it("consume un desafío aunque la respuesta WebAuthn sea inválida", async () => {
    const opciones = await adminA
      .post(`${BASE}/credenciales/registro/opciones`)
      .set("Origin", ORIGEN_LOCAL);
    expect(opciones.status, JSON.stringify(opciones.body)).toBe(200);

    const body = {
      desafioId: opciones.body.desafioId,
      respuesta: {
        id: "respuesta-de-prueba",
        rawId: "AQ==",
        type: "public-key",
        response: { clientDataJSON: "AQ==", attestationObject: "AQ==" },
      },
    };
    const primera = await adminA
      .post(`${BASE}/credenciales/registro/verificar`)
      .set("Origin", ORIGEN_LOCAL)
      .send(body);
    expect(primera.status).toBe(401);

    const repetida = await adminA
      .post(`${BASE}/credenciales/registro/verificar`)
      .set("Origin", ORIGEN_LOCAL)
      .send(body);
    expect(repetida.status).toBe(409);
  });

  it("limita los intentos de registro de credenciales y responde 429", async () => {
    const limiteAnterior = env.rateLimitMaxRequests;
    env.rateLimitMaxRequests = 2;
    const ip = `198.51.100.${Math.floor(Math.random() * 254) + 1}`;

    try {
      for (let intento = 0; intento < env.rateLimitMaxRequests; intento++) {
        const resultado = await adminA
          .post(`${BASE}/credenciales/registro/opciones`)
          .set("Origin", ORIGEN_LOCAL)
          .set("X-Forwarded-For", ip);
        expect(resultado.status, JSON.stringify(resultado.body)).toBe(200);
      }

      const limitado = await adminA
        .post(`${BASE}/credenciales/registro/opciones`)
        .set("Origin", ORIGEN_LOCAL)
        .set("X-Forwarded-For", ip);
      expect(limitado.status).toBe(429);
      expect(limitado.headers["retry-after"]).toBeDefined();
    } finally {
      env.rateLimitMaxRequests = limiteAnterior;
    }
  });

  it("rechaza la credencial de otra persona y no permite cambiar una firma", async () => {
    const registroId = idUnico("firma-ajena");
    const desafio = await adminA
      .post(`${BASE}/registros/prueba/${registroId}/desafio`)
      .set("Origin", ORIGEN_LOCAL);
    expect(desafio.status, JSON.stringify(desafio.body)).toBe(200);

    const firmaConCredencialAjena = await adminA
      .post(`${BASE}/registros/prueba/${registroId}/verificar`)
      .set("Origin", ORIGEN_LOCAL)
      .send({
        desafioId: desafio.body.desafioId,
        respuesta: {
          id: "credencial-operador-prueba",
          rawId: "AQ==",
          type: "public-key",
          response: {
            clientDataJSON: "AQ==",
            authenticatorData: "AQ==",
            signature: "AQ==",
          },
        },
      });
    expect(firmaConCredencialAjena.status).toBe(403);

    const registroPropio = idUnico("firma-propia");
    const primera = await crearFirmaDibujada(adminA, registroPropio);
    expect(primera.status, JSON.stringify(primera.body)).toBe(201);
    const firmaConOtroUsuario = await adminA
      .post(`${BASE}/registros/prueba/${idUnico("firma-sin-autor")}/dibujada`)
      .set("Origin", ORIGEN_LOCAL)
      .send({ firmaPng: PNG_DE_PRUEBA, usuarioId: operadorId });
    expect(firmaConOtroUsuario.status).toBe(400);
    const segunda = await crearFirmaDibujada(adminA, registroPropio);
    expect(segunda.status).toBe(409);
    const cambiada = await adminA
      .put(`${BASE}/registros/prueba/${registroPropio}`)
      .send({ firmaPng: PNG_DE_PRUEBA });
    expect(cambiada.status).toBe(409);

    const auditoria = await pool.query(
      `SELECT accion, detalle
         FROM platform_audit_log
        WHERE tenant_id = $1 AND accion = 'firmas.registro_firmar'
          AND detalle->>'registroId' = $2`,
      [empresaA.tenant.id, registroPropio]
    );
    expect(auditoria.rows).toHaveLength(1);
    expect(auditoria.rows[0].detalle.metodo).toBe("dibujada");
  });

  it("rechaza la firma dibujada si la solicitud no tiene un origen válido", async () => {
    const resultado = await adminA
      .post(`${BASE}/registros/prueba/${idUnico("firma-origen")}/dibujada`)
      .send({ firmaPng: PNG_DE_PRUEBA });

    expect(resultado.status).toBe(400);
  });

  it("mantiene las firmas aisladas entre empresas", async () => {
    const registroId = idUnico("firma-multitenant");
    const creada = await crearFirmaDibujada(adminA, registroId);
    expect(creada.status).toBe(201);

    const lectura = await adminB.get(`${BASE}/registros/prueba/${registroId}`);
    expect(lectura.status).toBe(200);
    expect(lectura.body.firmas).toEqual([]);
  });

  it("limita el registro de credenciales a quien inició sesión", async () => {
    const credencialesAdmin = await adminA.get(`${BASE}/credenciales`);
    const credencialesOperador = await operadorA.get(`${BASE}/credenciales`);

    expect(credencialesAdmin.body.credenciales).toHaveLength(1);
    expect(credencialesOperador.body.credenciales).toHaveLength(1);
    expect(credencialesAdmin.body.credenciales[0].credential_id).toBeUndefined();
  });
});
