/** tests/hora-de-llenado-sin-senal.test.ts
 *
 * Lo que el conductor o el líder de mina llena SIN SEÑAL se guarda con la hora en que lo llenó, no con la hora en que volvió
 * la señal (fatiga, checklist e IPERC).
 *  · El celular dice hace cuánto se llenó; `creado_en` es esa hora y `recibido_en` la de llegada. Con señal, NULL.
 *  · Un dato raro (futuro, muy viejo, texto) nunca hace perder el registro: vale la hora de llegada.
 *  · Cae en el día en que se llenó, aunque llegue otro día, y sale así en el PDF.
 *  · Lo que llegó tarde sigue pendiente de firma una semana desde que LLEGÓ.
 */
import { randomUUID } from "node:crypto";

import request from "supertest";
import { describe, it, expect, afterAll, beforeAll } from "vitest";

import { app, crearTenantDePrueba, borrarTenantDePrueba, dniUnico, idUnico } from "./helpers";
import { cabeceraDelCelular } from "./iperc-cabecera-fixture";
import { MODULOS } from "../src/modules/registry";
import { closeDatabase, withTenant } from "../src/server/config/database";
import { env } from "../src/server/config/env";
import { llegadaSinSenal } from "../src/server/services/pdfBase.service";
import { llenadoSinSenal } from "../src/server/shared/utils/llenadoSinSenal";

const PASSWORD = "ClaveDePrueba123";
const CABECERA = "X-Llenado-Hace-Ms";
const MIN = 60_000;
const HORA = 60 * MIN;
const DIA = 24 * HORA;
const RUTA = {
  fatiga: "/api/erp/fatiga",
  checklists: "/api/erp/checklists",
  iperc: "/api/erp/iperc",
} as const;
type Parte = keyof typeof RUTA;
const PARTES = Object.keys(RUTA) as Parte[];

type Agente = ReturnType<typeof request.agent>;
type Persona = { ag: Agente; id: string };
type Fila = { id: number; creado_en: string; recibido_en: string | null; fecha?: string };

const diaDeLima = (ms: number) =>
  new Date(ms).toLocaleDateString("en-CA", { timeZone: "America/Lima" });

describe("La hora de lo que se llena sin señal", () => {
  let empresa: Awaited<ReturnType<typeof crearTenantDePrueba>>;
  let tenantId: string;
  let admin: Agente;
  let conductor: Persona;
  let lider: Persona;
  let plantillaId: number;
  let lineaId: number;
  let peligroId: number;

  const entrar = async (quien: object) => {
    const ag = request.agent(app);
    const r = await ag
      .post("/api/auth/login")
      .send({ tenantSlug: empresa.tenant.slug, password: PASSWORD, ...quien });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return ag;
  };
  const persona = async (rol: string, nombre: string): Promise<Persona> => {
    const dni = dniUnico();
    const alta = await admin
      .post("/api/erp/usuarios")
      .send({ nombre, dni, password: PASSWORD, rol });
    expect(alta.status, JSON.stringify(alta.body)).toBe(201);
    return { ag: await entrar({ identificador: dni }), id: alta.body.id as string };
  };
  const cuerpo = (parte: Parte) => {
    const cliente_uuid = randomUUID();
    if (parte === "fatiga") {
      return {
        cliente_uuid,
        licencia: "A-IIb",
        respuestas: ["si", "no", "no", "no", "no", "no", "no", "si"].map((respuesta, i) => ({
          respuesta,
          ...(i === 7 && { detalle: "Parar y avisar" }),
        })),
      };
    }
    if (parte === "checklists") {
      return {
        cliente_uuid,
        activo_texto: "Camioneta 1",
        plantilla_id: plantillaId,
        items: [{ descripcion: "Luces", estado: "bien" }],
      };
    }
    return {
      cliente_uuid,
      origen: "celular",
      area_frente: "Acarreo en mina",
      ...cabeceraDelCelular(),
      linea_base_id: lineaId,
      items: [{ linea_base_item_id: peligroId, comprendido: true }],
    };
  };
  const enviar = (p: Persona, parte: Parte, hace?: string | number, datos = cuerpo(parte)) => {
    const r = p.ag.post(RUTA[parte]);
    if (hace !== undefined) r.set(CABECERA, String(hace));
    return r.send(datos);
  };
  const leer = async (p: Persona, parte: Parte, id: number) =>
    (await p.ag.get(`${RUTA[parte]}/${id}`)).body as Fila;
  /** A menos de 20 s: lo que tarda la prueba, no un cambio de hora. */
  const cerca = (iso: string, ms: number) =>
    expect(Math.abs(new Date(iso).getTime() - ms)).toBeLessThan(20_000);

  beforeAll(async () => {
    empresa = await crearTenantDePrueba(PASSWORD);
    tenantId = empresa.tenant.id;
    const r = await request(app)
      .put(`/api/platform/tenants/${tenantId}/modulos`)
      .set("Authorization", `Bearer ${env.platformAdminToken}`)
      .send({
        configuraciones: MODULOS.map((m) => ({
          modulo: m.id,
          estado: ["fatiga", "checklists", "iperc", "firmas"].includes(m.id)
            ? "habilitado"
            : "deshabilitado",
        })),
      });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    admin = await entrar({ email: empresa.usuario.email });
    conductor = await persona("conductor_mina", "Conductor de mina");
    lider = await persona("leader_mina", "Líder de mina");
    const plantilla = await admin.post(`${RUTA.checklists}/plantillas`).send({
      nombre: idUnico("Pre-uso"),
      items: [{ descripcion: "Luces", critica: false }],
    });
    expect(plantilla.status, JSON.stringify(plantilla.body)).toBe(201);
    plantillaId = Number(plantilla.body.id);
    const linea = await admin.post(`${RUTA.iperc}/lineas-base`).send({
      proceso_actividad: "Acarreo de mineral",
      area_frente: "Acarreo en mina",
      items: [
        {
          etapa_actividad: "Traslado",
          peligro: "Vías en mal estado",
          riesgo: "Volcadura",
          prob_inicial: "C",
          sev_inicial: 2,
          prob_residual: "D",
          sev_residual: 3,
          medidas_control: "Ingeniería: cuneteo. EPP: cinturón.",
        },
      ],
    });
    expect(linea.status, JSON.stringify(linea.body)).toBe(201);
    lineaId = Number(linea.body.id);
    peligroId = Number((await admin.get(`${RUTA.iperc}/lineas-base/${lineaId}`)).body.items[0].id);
    const aprobada = await admin
      .patch(`${RUTA.iperc}/lineas-base/${lineaId}/estado`)
      .send({ estado: "aprobado" });
    expect(aprobada.status, JSON.stringify(aprobada.body)).toBe(200);
  }, 60_000);

  afterAll(async () => {
    await borrarTenantDePrueba(tenantId);
    await closeDatabase();
  });

  for (const parte of PARTES) {
    it(`${parte}: guarda la hora en que se llenó y aparte la de llegada, para el conductor y para el líder`, async () => {
      for (const p of [conductor, lider]) {
        const ahora = Date.now();
        const r = await enviar(p, parte, 3 * HORA);
        expect(r.status, JSON.stringify(r.body)).toBe(201);
        cerca(r.body.creado_en, ahora - 3 * HORA);
        const fila = await leer(p, parte, r.body.id);
        cerca(fila.creado_en, ahora - 3 * HORA);
        cerca(fila.recibido_en!, ahora);
      }
    });

    it(`${parte}: con señal queda como siempre, sin hora de llegada aparte`, async () => {
      const r = await enviar(conductor, parte);
      expect(r.status, JSON.stringify(r.body)).toBe(201);
      const fila = await leer(conductor, parte, r.body.id);
      cerca(fila.creado_en, Date.now());
      expect(fila.recibido_en).toBeNull();
    });

    it(`${parte}: un dato raro no hace perder el registro, vale la hora de llegada`, async () => {
      for (const hace of ["-5000", "0", "ayer", "1e9", "1.5", String(8 * DIA), "9".repeat(40)]) {
        const r = await enviar(conductor, parte, hace);
        expect(r.status, `${hace}: ${JSON.stringify(r.body)}`).toBe(201);
        const fila = await leer(conductor, parte, r.body.id);
        cerca(fila.creado_en, Date.now());
        expect(fila.recibido_en, hace).toBeNull();
      }
    });

    it(`${parte}: el reintento no duplica ni cambia la hora`, async () => {
      const datos = cuerpo(parte);
      const primera = await enviar(conductor, parte, HORA, datos);
      const antes = await leer(conductor, parte, primera.body.id);
      const otra = await enviar(conductor, parte, 2 * HORA, datos);
      expect(otra.status).toBe(200);
      expect(otra.body.id).toBe(primera.body.id);
      expect(await leer(conductor, parte, primera.body.id)).toMatchObject({
        creado_en: antes.creado_en,
        recibido_en: antes.recibido_en,
      });
    });

    it(`${parte}: lo de hace días cae en su día, también en otro mes o año, y el PDF se descarga`, async () => {
      const cuando = Date.now() - 6 * DIA;
      const r = await enviar(conductor, parte, 6 * DIA);
      expect(r.status, JSON.stringify(r.body)).toBe(201);
      const id = r.body.id as number;
      cerca((await leer(conductor, parte, id)).creado_en, cuando);
      if (parte !== "fatiga") {
        const fecha = await withTenant(tenantId, (c) =>
          c.query<{ f: string }>(
            `SELECT to_char(fecha, 'YYYY-MM-DD') AS f FROM ${parte === "iperc" ? "ipercs" : "checklists"}
              WHERE tenant_id = $1 AND id = $2`,
            [tenantId, id]
          )
        );
        expect(fecha.rows[0].f).toBe(diaDeLima(cuando));
      }
      const pdf = await conductor.ag.get(`${RUTA[parte]}/${id}/pdf`);
      expect(pdf.status).toBe(200);
      expect(pdf.headers["content-type"]).toContain("application/pdf");
    });
  }

  it("lo que llegó tarde sigue pendiente de firma una semana desde que llegó", async () => {
    const mover = (tabla: string, id: number, creado: number, recibido: number) =>
      withTenant(tenantId, (c) =>
        c.query(
          `UPDATE ${tabla} SET creado_en = now() - make_interval(days => $3),
                  recibido_en = now() - make_interval(days => $4)
            WHERE tenant_id = $1 AND id = $2`,
          [tenantId, id, creado, recibido]
        )
      );
    const pendientes = async () =>
      ((await admin.get(`${RUTA.fatiga}?revision=pendiente&pageSize=100`)).body.data as Fila[]).map(
        (f) => f.id
      );
    const id = (await enviar(conductor, "fatiga", 6 * DIA)).body.id as number;
    expect(await pendientes()).toContain(id);
    await mover("fatiga_registros", id, 10, 5);
    expect(await pendientes()).toContain(id);
    await mover("fatiga_registros", id, 10, 8);
    expect(await pendientes()).not.toContain(id);
  });

  it("la cabecera se lee igual con cualquier valor, y el PDF solo dice «sin señal» cuando lo fue", () => {
    const con = (v?: string) =>
      ({ get: () => v }) as unknown as Parameters<typeof llenadoSinSenal>[0];
    const ahora = Date.UTC(2027, 0, 1, 5, 30);
    // Cruza la medianoche y el cambio de año.
    expect(llenadoSinSenal(con(String(HORA)), ahora)?.toISOString()).toBe(
      "2027-01-01T04:30:00.000Z"
    );
    for (const v of [undefined, "", "0", "-1", "x", String(7 * DIA + 1)]) {
      expect(llenadoSinSenal(con(v), ahora), String(v)).toBeNull();
    }
    expect(llenadoSinSenal(con(String(7 * DIA)), ahora)).not.toBeNull();
    expect(llegadaSinSenal(null)).toBeNull();
    expect(llegadaSinSenal("2027-01-01T14:42:00Z")).toContain("Llenado sin señal");
  });
});
