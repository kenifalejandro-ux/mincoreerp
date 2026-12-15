/** tests/ordenes-trabajo-liberacion.test.ts
 *
 * El líder libera la unidad (F5, 0228): con la regla encendida, completar la orden (y la conformidad del jefe, si
 * también se exige) no devuelve la unidad al trabajo hasta que el líder la libera con un botón. Solo la libera el
 * líder que ve la orden (o el administrador); nadie más.
 */
import request from "supertest";
import { describe, it, expect, afterAll, beforeAll } from "vitest";

import { app, crearTenantDePrueba, borrarTenantDePrueba, dniUnico, idUnico } from "./helpers";
import { MODULOS } from "../src/modules/registry";
import { closeDatabase } from "../src/server/config/database";
import { env } from "../src/server/config/env";

const PASSWORD = "ClaveDePrueba123";
const OT = "/api/erp/ordenes_trabajo";
const MANT = "/api/erp/mantenimiento";

type Agente = ReturnType<typeof request.agent>;

describe("Órdenes de trabajo: el líder libera la unidad (F5)", () => {
  let tenantId: string;
  let admin: Agente;
  let lider: Agente;
  let liderAjeno: Agente;
  let jefe: Agente;
  let jefeId: string;
  let conductor: Agente;
  let equipoId: number;
  let slug: string;

  const alta = async (rol: string, nombre: string) => {
    const dni = dniUnico();
    const r = await admin.post("/api/erp/usuarios").send({ nombre, dni, password: PASSWORD, rol });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const ag = request.agent(app);
    const login = await ag
      .post("/api/auth/login")
      .send({ tenantSlug: slug, identificador: dni, password: PASSWORD });
    expect(login.status, JSON.stringify(login.body)).toBe(200);
    return { ag, id: r.body.id as string };
  };
  const reglas = async (cambios: Record<string, boolean>) =>
    expect((await admin.put(`${MANT}/config`).send(cambios)).status).toBe(200);
  /** Una correctiva urgente de la unidad, completada. */
  const completada = async () => {
    const o = await admin
      .post(OT)
      .send({ equipo_id: equipoId, titulo: idUnico("Frenos"), prioridad: "urgente" });
    expect(o.status, JSON.stringify(o.body)).toBe(201);
    const id = Number(o.body.id);
    for (const estado of ["en_progreso", "completada"]) {
      const r = await admin.patch(`${OT}/${id}/estado`).send({ estado });
      expect(r.status, JSON.stringify(r.body)).toBe(200);
    }
    return id;
  };
  const estadoUnidad = async () => {
    const r = await admin.get(`${MANT}/equipos`);
    return r.body.equipos[0] as { estado: string; motivo: string | null };
  };
  const liberar = (quien: Agente, id: number) => quien.patch(`${OT}/${id}/liberar-unidad`);

  beforeAll(async () => {
    const e = await crearTenantDePrueba(PASSWORD);
    tenantId = e.tenant.id;
    slug = e.tenant.slug;
    const m = await request(app)
      .put(`/api/platform/tenants/${tenantId}/modulos`)
      .set("Authorization", `Bearer ${env.platformAdminToken}`)
      .send({
        configuraciones: MODULOS.map((x) => ({
          modulo: x.id,
          estado: ["mantenimiento", "ordenes_trabajo"].includes(x.id)
            ? "habilitado"
            : "deshabilitado",
        })),
      });
    expect(m.status).toBe(200);
    admin = request.agent(app);
    await admin
      .post("/api/auth/login")
      .send({ tenantSlug: slug, email: e.usuario.email, password: PASSWORD });

    const u = await admin
      .post(`${MANT}/equipos`)
      .send({ placa_codigo: "LIB-001", tipo: "Volquete" });
    expect(u.status, JSON.stringify(u.body)).toBe(201);
    equipoId = Number(u.body.id);

    const l = await alta("leader_mina", "Líder Uno");
    lider = l.ag;
    liderAjeno = (await alta("leader_mina", "Líder Sin Equipo")).ag;
    const j = await alta("jefe_mantenimiento", "Jefe Uno");
    jefe = j.ag;
    jefeId = j.id;
    conductor = (await alta("conductor_mina", "Conductor Uno")).ag;
    const alcance = await admin
      .put(`${MANT}/lideres/${l.id}/alcance`)
      .send({ reglas: [{ tipo: "unidad", id: equipoId }] });
    expect(alcance.status, JSON.stringify(alcance.body)).toBe(200);
  }, 120_000);

  afterAll(async () => {
    await borrarTenantDePrueba(tenantId);
    await closeDatabase();
  }, 60_000);

  it("sin la regla, completar libera la unidad y no hay nada que liberar", async () => {
    const id = await completada();
    expect((await admin.get(`${OT}/${id}`)).body.requiere_liberacion).toBe(false);
    expect((await estadoUnidad()).estado).toBe("operativa");
    expect((await liberar(lider, id)).status).toBe(409);
  });

  it("con la regla la unidad sigue parada hasta que el líder la libera", async () => {
    await reglas({ exige_liberacion: true });
    const id = await completada();
    expect((await admin.get(`${OT}/${id}`)).body).toMatchObject({
      requiere_liberacion: true,
      liberada_en: null,
    });
    const parada = await estadoUnidad();
    expect(parada.estado).toBe("detenida");
    expect(parada.motivo).toContain("falta liberación");
    const pendientes = await admin.get(`${OT}?por_liberar=true`);
    expect((pendientes.body.data as { id: number }[]).map((o) => o.id)).toEqual([id]);

    // Nadie más la libera: ni el jefe, ni el conductor, ni un líder que no ve la orden.
    expect((await liberar(jefe, id)).status).toBe(403);
    expect((await liberar(conductor, id)).status).toBe(403);
    expect((await liberar(liderAjeno, id)).status).toBe(404);

    const dada = await liberar(lider, id);
    expect(dada.status, JSON.stringify(dada.body)).toBe(200);
    expect(dada.body.liberada_por_nombre).toBe("Líder Uno");
    // Un reenvío no cambia nada.
    expect((await liberar(lider, id)).body.liberada_en).toBe(dada.body.liberada_en);
    expect((await estadoUnidad()).estado).toBe("operativa");
    expect((await admin.get(`${OT}/${id}`)).body).toMatchObject({
      liberada_por_nombre: "Líder Uno",
    });
    // El líder no gana otras escrituras.
    expect((await lider.patch(`${OT}/${id}/estado`).send({ estado: "cancelada" })).status).toBe(
      403
    );
  });

  it("con las dos reglas, el líder libera después de la conformidad del jefe", async () => {
    await reglas({ exige_conformidad: true, exige_liberacion: true });
    const id = await completada();
    expect((await liberar(lider, id)).body.message).toContain("conformidad del jefe");
    expect((await estadoUnidad()).motivo).toContain("falta conformidad");

    const casilla = await admin.put(`/api/erp/usuarios/${jefeId}/permisos`).send({
      modulos: ["ordenes_trabajo", "mantenimiento"].map((modulo) => ({
        modulo,
        asignado: true,
        nivel: "operar",
      })),
      pestanas: [{ modulo: "ordenes_trabajo", pestana: "conformidad:dar", permitido: true }],
    });
    expect(casilla.status, JSON.stringify(casilla.body)).toBe(200);
    const conformidad = await jefe.patch(`${OT}/${id}/conformidad`);
    expect(conformidad.status, JSON.stringify(conformidad.body)).toBe(200);
    // La conformidad sola ya no libera: falta el líder.
    expect((await estadoUnidad()).motivo).toContain("falta liberación");
    expect((await liberar(lider, id)).status).toBe(200);
    expect((await estadoUnidad()).estado).toBe("operativa");
  });

  it("apagar la regla después libera las órdenes que esperaban", async () => {
    await reglas({ exige_conformidad: false, exige_liberacion: true });
    await completada();
    expect((await estadoUnidad()).estado).toBe("detenida");
    await reglas({ exige_liberacion: false });
    expect((await estadoUnidad()).estado).toBe("operativa");
  });
});
