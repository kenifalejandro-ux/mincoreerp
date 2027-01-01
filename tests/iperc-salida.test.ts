/** tests/iperc-salida.test.ts
 *
 * Si el conductor de mina puede empezar la tarea, y el rechazo con motivo (#803), por perfil:
 *  · Conductor: su IPERC dice «sale», «espera» o «no sale» según lo que registró. El del líder no lleva esa respuesta.
 *  · Líder y SSOMA: ven en «Esperan tu respuesta» los ya firmados que esperan o no salen; el líder, solo los de su gente.
 *  · Lo que no deja salir no se aprueba. Rechazar pide el motivo, también por la API; la línea base no.
 */
import request from "supertest";
import { describe, it, expect, afterAll, beforeAll } from "vitest";

import { app, crearTenantDePrueba, borrarTenantDePrueba, dniUnico } from "./helpers";
import { cabeceraDelCelular, verificacionCompleta } from "./iperc-cabecera-fixture";
import { MODULOS } from "../src/modules/registry";
import { closeDatabase, withTenant } from "../src/server/config/database";
import { env } from "../src/server/config/env";

const BEARER = `Bearer ${env.platformAdminToken}`;
const PASSWORD = "ClaveDePrueba123";
const I = "/api/erp/iperc";
const ORIGEN = "http://localhost:5173";
const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jEA0AAAAASUVORK5CYII=";

type Agente = ReturnType<typeof request.agent>;
interface Persona {
  ag: Agente;
  id: string;
}
/** Una tarea de la línea base aprobada: su id y el de sus peligros. */
interface Tarea {
  id: number;
  items: number[];
}

describe("¿El conductor puede empezar la tarea?", () => {
  let tenantId: string;
  let slug: string;
  let admin: Agente;
  let conductor: Persona;
  let otroConductor: Persona;
  let lider: Persona;
  let ssoma: Persona;
  let normal: Tarea;
  let otraTarea: Tarea;
  let peligrosa: Tarea;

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
  const tarea = async (nombre: string, prob_residual: string, sev_residual: number) => {
    const base = await admin.post(`${I}/lineas-base`).send({
      proceso_actividad: nombre,
      area_frente: "Cantera",
      items: [
        {
          etapa_actividad: nombre,
          peligro: "Talud inestable",
          riesgo: "Golpe",
          prob_inicial: "A",
          sev_inicial: 1,
          prob_residual,
          sev_residual,
          medidas_control: "Casco",
        },
      ],
    });
    expect(base.status, JSON.stringify(base.body)).toBe(201);
    const id = base.body.id as number;
    expect(
      (await admin.patch(`${I}/lineas-base/${id}/estado`).send({ estado: "aprobado" })).status
    ).toBe(200);
    const items = (await admin.get(`${I}/lineas-base/${id}`)).body.items as { id: number }[];
    return { id, items: items.map((i) => i.id) };
  };
  /** Nada delicado: solo lo que cambia cada prueba. */
  const respuestas = (cambios: Record<string, Record<string, boolean>> = {}) => {
    const v = verificacionCompleta(false);
    v.riesgos_criticos = Object.fromEntries(
      Object.keys(v.riesgos_criticos).map((k) => [k, k === "equipos_moviles_pesados"])
    );
    for (const [g, c] of Object.entries(cambios)) v[g] = { ...v[g], ...c };
    return v;
  };
  const ALTURA = { riesgos_criticos: { trabajos_altura: true } };
  const llenar = async (quien: Persona, t: Tarea, cambios = {}) => {
    const r = await quien.ag.post(I).send({
      origen: "celular",
      area_frente: "Cantera",
      ...cabeceraDelCelular({ verificacion: respuestas(cambios) }),
      linea_base_id: t.id,
      items: t.items.map((id) => ({ linea_base_item_id: id, comprendido: true })),
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return r.body as { id: number; salida?: string; salida_motivos?: string[] };
  };
  const firmar = async (quien: Persona, id: number) => {
    const r = await quien.ag
      .post(`/api/erp/firmas/registros/iperc/${id}/dibujada`)
      .set("Origin", ORIGEN)
      .send({ firmaPng: PNG });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
  };
  const decidir = (quien: Persona, id: number, cuerpo: object) =>
    quien.ag.patch(`${I}/${id}/estado`).send(cuerpo);
  const porResponder = async (quien: Persona) => {
    const r = await quien.ag.get(`${I}/por-responder`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return (r.body.data as { id: number }[]).map((x) => x.id);
  };
  /** Lo que ve el líder en «Por confirmar» del celular (#778): también los que no tienen a nadie detenido. */
  const porConfirmar = async (quien: Persona) => {
    const r = await quien.ag.get(`${I}/por-responder?todos=1`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return (r.body.data as { id: number }[]).map((x) => x.id);
  };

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
    conductor = await persona("conductor_mina", "Conductor Uno");
    otroConductor = await persona("conductor_mina", "Conductor Dos");
    lider = await persona("leader_mina", "Líder Uno");
    ssoma = await persona("supervisor_ssoma", "Ing. SSOMA");
    const alcance = await admin
      .put(`/api/erp/mantenimiento/lideres/${lider.id}/alcance`)
      .send({ reglas: [{ tipo: "persona", id: conductor.id }] });
    expect(alcance.status, JSON.stringify(alcance.body)).toBe(200);
    normal = await tarea("Transporte", "D", 4);
    otraTarea = await tarea("Carguío", "D", 4);
    peligrosa = await tarea("Desquinche", "A", 1);
  }, 240_000);

  afterAll(async () => {
    await borrarTenantDePrueba(tenantId);
    await closeDatabase();
  }, 60_000);

  it("el IPERC del conductor responde según lo que registró, y queda guardado", async () => {
    expect(await llenar(conductor, normal)).toMatchObject({ salida: "sale", salida_motivos: [] });
    const espera = await llenar(conductor, normal, ALTURA);
    expect(espera).toMatchObject({ salida: "espera", salida_motivos: ["Trabajos en altura"] });
    expect(await llenar(conductor, peligrosa)).toMatchObject({
      salida: "no_sale",
      salida_motivos: ["Riesgo residual ALTO: Talud inestable"],
    });
    const malas = await llenar(conductor, normal, {
      herramientas_equipos: { en_perfecto_estado: false },
    });
    expect(malas.salida).toBe("no_sale");
    // Lo que se le dijo se lee igual en su lista y en el detalle.
    const enLista = (await conductor.ag.get(I)).body.data.find(
      (i: { id: number }) => i.id === espera.id
    );
    expect(enLista).toMatchObject({ salida: "espera", salida_motivos: ["Trabajos en altura"] });
    expect((await conductor.ag.get(`${I}/${espera.id}`)).body.salida).toBe("espera");
  });

  it("el IPERC del líder sigue como estaba: sin esa respuesta", async () => {
    const suyo = await llenar(lider, normal, ALTURA);
    expect((await lider.ag.get(`${I}/${suyo.id}`)).body.salida).toBeNull();
  });

  it("«Esperan tu respuesta»: firmados que esperan o no salen; el líder, solo los de su gente", async () => {
    const sale = await llenar(conductor, normal);
    await firmar(conductor, sale.id);
    const espera = await llenar(conductor, otraTarea, ALTURA);
    // Sin la firma del conductor todavía no se decide.
    expect(await porResponder(lider)).not.toContain(espera.id);
    await firmar(conductor, espera.id);
    const ajeno = await llenar(otroConductor, peligrosa);
    await firmar(otroConductor, ajeno.id);

    expect(await porResponder(lider)).toEqual([espera.id]);
    expect(await porResponder(ssoma)).toEqual([espera.id, ajeno.id]);
    expect((await conductor.ag.get(`${I}/por-responder`)).status).toBe(403);

    // Si el conductor llena otro de la misma tarea, el anterior deja de pedir respuesta.
    const corregido = await llenar(conductor, otraTarea);
    await firmar(conductor, corregido.id);
    expect(await porResponder(lider)).toEqual([]);
  });

  it("«Por confirmar» del celular: también los que ya salieron; primero los detenidos y solo los de su gente", async () => {
    const sale = await llenar(conductor, normal);
    // Sin la firma de quien lo llenó no se puede aprobar: todavía no se ofrece.
    expect(await porConfirmar(lider)).not.toContain(sale.id);
    await firmar(conductor, sale.id);
    const espera = await llenar(conductor, otraTarea, ALTURA);
    await firmar(conductor, espera.id);
    const ajeno = await llenar(otroConductor, normal);
    await firmar(otroConductor, ajeno.id);
    const suyo = await llenar(lider, normal);
    await firmar(lider, suyo.id);

    const ids = await porConfirmar(lider);
    expect(ids[0]).toBe(espera.id);
    expect(ids).toContain(sale.id);
    expect(ids).not.toContain(ajeno.id);
    expect(ids).not.toContain(suyo.id);
    // La de siempre no cambia: solo los detenidos.
    expect(await porResponder(lider)).toEqual([espera.id]);
    expect((await conductor.ag.get(`${I}/por-responder?todos=1`)).status).toBe(403);

    // Al aprobarlo deja de estar por confirmar, y uno de hace más de una semana queda para la laptop.
    await firmar(lider, sale.id);
    expect((await decidir(lider, sale.id, { estado: "aprobado" })).status).toBe(200);
    expect(await porConfirmar(lider)).not.toContain(sale.id);
    const deHaceDias = (dias: number) =>
      withTenant(tenantId, async (c) => {
        const r = await c.query<{ id: number }>(
          `INSERT INTO ipercs (tenant_id, tipo, area_frente, usuario_id, creado_en)
           VALUES ($1, 'continuo', 'Cantera', $2, now() - make_interval(days => $3)) RETURNING id`,
          [tenantId, conductor.id, dias]
        );
        return r.rows[0].id;
      });
    const reciente = await deHaceDias(6);
    const viejo = await deHaceDias(8);
    const despues = await porConfirmar(lider);
    expect(despues).toContain(reciente);
    expect(despues).not.toContain(viejo);
  });

  it("el líder confirma lo delicado; lo que no deja salir no lo aprueba nadie", async () => {
    const espera = await llenar(conductor, normal, ALTURA);
    await firmar(conductor, espera.id);
    await firmar(lider, espera.id);
    expect((await decidir(lider, espera.id, { estado: "aprobado" })).status).toBe(200);
    expect(await porResponder(lider)).not.toContain(espera.id);

    const no = await llenar(conductor, peligrosa);
    await firmar(conductor, no.id);
    await firmar(ssoma, no.id);
    const r = await decidir(ssoma, no.id, { estado: "aprobado" });
    expect(r.status).toBe(409);
    expect(r.body.message).toContain("no puede empezar");
    expect((await admin.patch(`${I}/${no.id}/estado`).send({ estado: "aprobado" })).status).toBe(
      409
    );
    expect((await conductor.ag.get(`${I}/${no.id}`)).body.estado).toBe("borrador");
  });

  it("rechazar pide el motivo, y el conductor lo lee con quién lo rechazó", async () => {
    const { id } = await llenar(conductor, normal);
    await firmar(conductor, id);
    for (const motivo of [undefined, "", "  ", "ab", "x".repeat(501)]) {
      expect((await decidir(lider, id, { estado: "rechazado", motivo })).status).toBe(400);
    }
    const ok = await decidir(lider, id, { estado: "rechazado", motivo: "  Falta el cono  " });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    const suyo = (await conductor.ag.get(I)).body.data.find((i: { id: number }) => i.id === id);
    expect(suyo).toMatchObject({
      estado: "rechazado",
      motivo_rechazo: "Falta el cono",
      aprobado_por_nombre: "Líder Uno",
    });
  });

  it("al aprobar no se guarda un motivo, y la línea base se rechaza sin motivo", async () => {
    const { id } = await llenar(conductor, normal);
    await firmar(conductor, id);
    await firmar(lider, id);
    const ok = await decidir(lider, id, { estado: "aprobado", motivo: "no va" });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect((await lider.ag.get(`${I}/${id}`)).body.motivo_rechazo).toBeNull();

    const base = await admin.post(`${I}/lineas-base`).send({
      proceso_actividad: "Otra",
      items: [
        {
          etapa_actividad: "a",
          peligro: "b",
          riesgo: "c",
          prob_inicial: "A",
          sev_inicial: 1,
          prob_residual: "D",
          sev_residual: 4,
          medidas_control: "d",
        },
      ],
    });
    expect(
      (await admin.patch(`${I}/lineas-base/${base.body.id}/estado`).send({ estado: "rechazado" }))
        .status
    ).toBe(200);
  });

  it("la firma del IPERC avisa en vivo, para que el líder lo vea al instante", async () => {
    const { id } = await llenar(conductor, normal, ALTURA);
    await firmar(conductor, id);
    const { rows } = await withTenant(tenantId, (c) =>
      c.query(
        `SELECT 1 FROM eventos_tiempo_real
          WHERE tenant_id = $1 AND tipo = 'iperc.firmado' AND payload->>'ipercId' = $2`,
        [tenantId, String(id)]
      )
    );
    expect(rows).toHaveLength(1);
  });
});
