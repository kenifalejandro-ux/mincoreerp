/** tests/combustible-tanquetas-por-perfil.test.ts
 *
 * Quién usa tanquetas, aplicado a las rutas (migración 0229): el conductor de ruta las tiene apagadas por
 * defecto (carga en grifos), el conductor de mina y el operario las tienen encendidas y cargan SOLO desde la
 * tanqueta que les asignaron. El interruptor se lee en vivo: un cambio del administrador rige sin que nadie
 * vuelva a iniciar sesión.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import {
  app,
  crearTenantDePrueba,
  borrarTenantDePrueba,
  idUnico,
  dniUnico,
  habilitarTanquetas,
} from "./helpers";
import { closeDatabase } from "../src/server/config/database";

const C = "/api/erp/combustible";
const MENSAJE = "Tu empresa no usa tanquetas para tu perfil";

type Rol = "conductor_ruta" | "conductor_mina" | "operario";
interface Persona {
  rol: Rol;
  agente: ReturnType<typeof request.agent>;
  unidad: number;
  tanqueta: number;
  usuario: { modulosPermitidos: string[] };
}

describe("combustible: tanquetas por perfil (0229)", () => {
  const password = "ClaveDePrueba123";
  const admin = request.agent(app);
  let tenantId: string;
  let slug: string;
  let grifo: number;
  let tanque: number;
  let nVale = 1;
  let medidor = 1000;
  const gente = {} as Record<Rol, Persona>;

  async function tanquetaAsignada(equipoId: number, cantidad = 100) {
    const t = await admin.post(`${C}/tanquetas`).send({ grifo_interno_id: grifo });
    const id = Number(t.body.id);
    const v = await admin.post(`${C}/despachos`).send({
      origen: "tanque_propio",
      combustible_id: tanque,
      tipo_combustible: "diesel_b5",
      tipo_destino: "reserva_cubeta",
      tanqueta_destino_id: id,
      serie_talonario: "HMC",
      n_vale: nVale++,
      cantidad,
      lectura_contometro: cantidad,
      costo_unitario: 16,
    });
    expect(v.status, JSON.stringify(v.body)).toBe(201);
    const a = await admin
      .put(`${C}/tanquetas/${id}/asignar`)
      .send({ equipo_id: equipoId, serie_talonario: "ASG", n_vale: nVale++ });
    expect(a.status, JSON.stringify(a.body)).toBe(200);
    return id;
  }

  async function persona(rol: Rol): Promise<Persona> {
    const dni = dniUnico();
    const alta = await admin
      .post("/api/erp/usuarios")
      .send({ nombre: `Persona ${rol}`, dni, password, rol });
    expect(alta.status, JSON.stringify(alta.body)).toBe(201);
    const agente = request.agent(app);
    const login = await agente
      .post("/api/auth/login")
      .send({ tenantSlug: slug, identificador: dni, password });
    expect(login.status, JSON.stringify(login.body)).toBe(200);
    const equipo = await admin.post("/api/erp/equipos").send({
      placa_codigo: idUnico("VQ"),
      tipo: "VOLQUETE",
      tipo_medidor: "horometro",
      grifo_interno_id: grifo,
      conductor_nombre: "Alguien",
      conductor_dni: dni,
    });
    expect(equipo.status, JSON.stringify(equipo.body)).toBe(201);
    const unidad = equipo.body.id as number;
    return {
      rol,
      agente,
      unidad,
      tanqueta: await tanquetaAsignada(unidad),
      usuario: login.body.usuario ?? login.body,
    };
  }

  const cargar = (p: Persona, extra: Record<string, unknown> = {}) =>
    p.agente.post(`${C}/despachos`).send({
      origen: "tanqueta",
      tanqueta_origen_id: p.tanqueta,
      tipo_combustible: "diesel_b5",
      tipo_destino: "equipo",
      equipo_id: p.unidad,
      cantidad: 10,
      lectura_horometro: medidor++,
      ...extra,
    });

  const interruptores = (v: Partial<Record<Rol, boolean>>) =>
    admin.put(`${C}/config/tanquetas`).send({
      conductor_ruta: false,
      conductor_mina: true,
      operario: true,
      ...v,
    });

  beforeAll(async () => {
    const creado = await crearTenantDePrueba(password);
    tenantId = creado.tenant.id;
    slug = creado.tenant.slug;
    await admin
      .post("/api/auth/login")
      .send({ tenantSlug: slug, email: creado.usuario.email, password });
    grifo = (await admin.get("/api/erp/sedes")).body.sedes[0].grifos[0].id;
    tanque = (
      await admin.post(C).send({
        codigo: idUnico("TQ"),
        tanque_nombre: "Huamachuco",
        tipo_combustible: "diesel_b5",
        unidad: "gal",
        tipo_punto: "fijo",
        capacidad_total: 10000,
        nivel_actual: 8000,
        requiere_documento: false,
        grifo_interno_id: grifo,
      })
    ).body.id;
    for (const rol of ["conductor_ruta", "conductor_mina", "operario"] as const) {
      gente[rol] = await persona(rol);
    }
  });

  afterAll(async () => {
    await borrarTenantDePrueba(tenantId);
    await closeDatabase();
  });

  it("el conductor de mina y el operario traen Combustible y nada más de combustible-relacionado", () => {
    expect(gente.conductor_mina.usuario.modulosPermitidos).toContain("combustible");
    expect(gente.operario.usuario.modulosPermitidos).toContain("combustible");
    expect(gente.operario.usuario.modulosPermitidos).not.toContain("equipos");
  });

  it("por defecto: ruta apagado, mina y operario encendidos (/tanquetas/habilitada)", async () => {
    const dice = async (p: Persona) => (await p.agente.get(`${C}/tanquetas/habilitada`)).body;
    expect(await dice(gente.conductor_ruta)).toEqual({ habilitada: false });
    expect(await dice(gente.conductor_mina)).toEqual({ habilitada: true });
    expect(await dice(gente.operario)).toEqual({ habilitada: true });
    // La oficina no usa esta pestaña del conductor.
    expect((await admin.get(`${C}/tanquetas/habilitada`)).body).toEqual({ habilitada: false });
  });

  it("conductor de ruta apagado: no entra a ninguna ruta de la tanqueta (403 con el motivo)", async () => {
    const p = gente.conductor_ruta;
    for (const ruta of [
      `${C}/tanquetas/mias`,
      `${C}/tanquetas/mias/cerradas`,
      `${C}/tanquetas/${p.tanqueta}/kardex`,
      `${C}/despachos?origen=tanqueta`,
    ]) {
      const r = await p.agente.get(ruta);
      expect(r.status, ruta).toBe(403);
      expect(r.body.message, ruta).toBe(MENSAJE);
    }
    const carga = await cargar(p);
    expect(carga.status).toBe(403);
    expect(carga.body.message).toBe(MENSAJE);
  });

  it("conductor de ruta apagado: lo de su carga en grifo sigue funcionando", async () => {
    const p = gente.conductor_ruta;
    expect((await p.agente.get(`${C}/mi-unidad-asignada`)).status).toBe(200);
    expect((await p.agente.get(`${C}/equipos-destino?pageSize=50`)).status).toBe(200);
    expect((await p.agente.get(`${C}/tanquetas/formulario`)).status).toBe(200);
  });

  it.each(["conductor_mina", "operario"] as const)(
    "%s encendido: ve su tanqueta, carga desde ella y solo ve lo suyo",
    async (rol) => {
      const p = gente[rol];
      const mias = await p.agente.get(`${C}/tanquetas/mias`);
      expect(mias.status, JSON.stringify(mias.body)).toBe(200);
      const ids = (mias.body as { id: number }[]).map((t) => t.id);
      expect(ids).toEqual([p.tanqueta]);

      const carga = await cargar(p);
      expect(carga.status, JSON.stringify(carga.body)).toBe(201);

      const kardex = await p.agente.get(`${C}/tanquetas/${p.tanqueta}/kardex`);
      expect(kardex.status).toBe(200);

      const suyas = await p.agente.get(`${C}/despachos?origen=tanqueta`);
      expect(suyas.status).toBe(200);
      const filas = (suyas.body.data ?? suyas.body) as { id: number }[];
      expect(filas.map((f) => f.id)).toContain(carga.body.id);

      const ajena = await p.agente.get(
        `${C}/tanquetas/${gente[rol === "operario" ? "conductor_mina" : "operario"].tanqueta}/kardex`
      );
      expect(ajena.status).toBe(404);
    }
  );

  it("el conductor de mina no puede cargar de la tanqueta de otro, ni del tanque, ni en un grifo", async () => {
    const p = gente.conductor_mina;
    const deOtro = await cargar(p, { tanqueta_origen_id: gente.operario.tanqueta });
    expect([400, 403, 404]).toContain(deOtro.status);

    const delTanque = await p.agente.post(`${C}/despachos`).send({
      origen: "tanque_propio",
      combustible_id: tanque,
      tipo_combustible: "diesel_b5",
      tipo_destino: "equipo",
      equipo_id: p.unidad,
      serie_talonario: "HMC",
      n_vale: nVale++,
      cantidad: 10,
      lectura_contometro: 10,
      costo_unitario: 16,
    });
    expect([400, 403]).toContain(delTanque.status);
    expect(JSON.stringify(delTanque.body)).toMatch(/solo las cargas desde tu tanqueta/);

    const enGrifo = await p.agente.post(`${C}/despachos`).send({
      origen: "compra_externa",
      tipo_combustible: "diesel_b5",
      tipo_destino: "equipo",
      equipo_id: p.unidad,
      cantidad: 10,
      lectura_horometro: medidor++,
    });
    expect([400, 403]).toContain(enGrifo.status);
  });

  it("el conductor de mina no entra al panel de Combustible ni a las tanquetas de la oficina", async () => {
    const p = gente.conductor_mina;
    for (const ruta of [C, `${C}/tanquetas`, `${C}/alertas`, `${C}/config`]) {
      const r = await p.agente.get(ruta);
      expect([401, 403], ruta).toContain(r.status);
    }
  });

  it("encender el interruptor del conductor de ruta rige en el acto, sin volver a entrar", async () => {
    expect((await interruptores({ conductor_ruta: true })).status).toBe(200);
    const p = gente.conductor_ruta;
    const mias = await p.agente.get(`${C}/tanquetas/mias`);
    expect(mias.status, JSON.stringify(mias.body)).toBe(200);
    expect((await p.agente.get(`${C}/tanquetas/habilitada`)).body).toEqual({ habilitada: true });
    const carga = await cargar(p);
    expect(carga.status, JSON.stringify(carga.body)).toBe(201);
  });

  it("apagar el de un perfil lo deja fuera y no toca a los otros dos", async () => {
    expect((await interruptores({ conductor_ruta: true, conductor_mina: false })).status).toBe(200);
    const mina = gente.conductor_mina;
    expect((await mina.agente.get(`${C}/tanquetas/mias`)).status).toBe(403);
    expect((await cargar(mina)).status).toBe(403);
    expect((await mina.agente.get(`${C}/tanquetas/habilitada`)).body).toEqual({
      habilitada: false,
    });
    expect((await gente.operario.agente.get(`${C}/tanquetas/mias`)).status).toBe(200);
    expect((await gente.conductor_ruta.agente.get(`${C}/tanquetas/mias`)).status).toBe(200);
  });

  it("con todo apagado, los tres quedan fuera; la oficina sigue con sus tanquetas", async () => {
    expect(
      (await interruptores({ conductor_ruta: false, conductor_mina: false, operario: false }))
        .status
    ).toBe(200);
    for (const rol of ["conductor_ruta", "conductor_mina", "operario"] as const) {
      expect((await gente[rol].agente.get(`${C}/tanquetas/mias`)).status, rol).toBe(403);
    }
    expect((await admin.get(`${C}/tanquetas`)).status).toBe(200);
    await habilitarTanquetas(tenantId, {
      conductor_ruta: false,
      conductor_mina: true,
      operario: true,
    });
  });
});
